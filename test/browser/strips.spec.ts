import {everywhere, expect, PIXEL, test, type XY} from './app.ts';

// Corridors, arrows and orbits: a line with a width, which people set after placing its points.

/** Straight, and 60 pixels wide. The handle for that is on its right side, a quarter of the way along. */
const corridor = {type: 'LineString', points: [[200, 300], [600, 300]], shape: {type: 'corridor', width: 60 * PIXEL}};
const width: XY = [300, 330];

/** About this many pixels wide. Further north, a pixel is a bit shorter. */
const wide = (type: string, pixels: number) => ({type, width: expect.closeTo(pixels * PIXEL, -1)});

everywhere(() => {
	test('a corridor gets its points first, and then its width', async ({app}) => {
		await app.button('Corridor').click();
		await app.click([200, 200], [400, 200], [400, 400]);
		await app.press('Enter');
		await expect(app.page.getByText('Move away from the line to set the width')).toBeVisible();
		await app.page.mouse.move(300, 230);
		expect(await app.label()).toEqual(['Length 5.76 km', 'Width 864 m', 'Area 4.98 km²']);
		await app.click([300, 230]);
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [400, 400]]]);
		expect(await app.saved()).toEqual([wide('corridor', 60)]);
		expect(await app.events()).toBe('tool tool create select');
		expect(await app.bar()).toEqual(['Length 5.76 km', 'Width 864 m', 'Area 4.98 km²']);

		await app.button('Corridor').click();
		await app.click([500, 200], [700, 200], [700, 200]); // a click on the last point is the same as Enter
		await app.drag([600, 300], [600, 280], [600, 250]);
		expect((await app.saved())[1]).toEqual(wide('corridor', 100));
		expect(await app.drafts()).toBe(0); // the drafts are gone
	});

	test('an orbit has any number of points, and it\'s round at its ends and around its bends', async ({app}) => {
		await app.button('Orbit').click();
		await app.click([200, 300], [400, 300], [400, 450], [400, 450]); // a click on the last point is the same as Enter
		await expect(app.page.getByText('Move away from the line to set the width')).toBeVisible();
		await app.click([300, 260]);
		expect(await app.shapes()).toEqual([[[200, 300], [400, 300], [400, 450]]]);
		expect(await app.saved()).toEqual([wide('orbit', 80)]);
		expect(await app.events()).toBe('tool tool create select');
		expect(await app.bar()).toEqual(['Length 5.04 km', 'Width 1.15 km', 'Perimeter 13.5 km', 'Area 6.78 km²']);

		const around = async (all: [place: XY, isOn: 0 | 1][]) => {
			await app.press('Escape', 'Escape');
			for (const [place, isOn] of all) {
				await app.click(place);
				expect([place, await app.selected()]).toEqual([place, isOn]);
				await app.press('Escape');
			}
		};
		await around([ // beside each round part, and where a corner would be
			[[165, 300], 1], [[166, 266], 0], [[400, 485], 1], [[434, 484], 0], [[426, 274], 1], [[433, 267], 0], [[345, 355], 0]
		]);
		await app.click([300, 280]);
		await app.drag([300, 300], [300, 200]); // the middle of an edge, which gets another point
		await app.drag([400, 450], [500, 300]);
		expect(await app.shapes()).toEqual([[[200, 300], [300, 200], [400, 300], [500, 300]]]);
		await around([[[300, 165], 1], [[275, 172], 1], [[262, 165], 0], [[535, 300], 1], [[400, 336], 1], [[300, 300], 0]]);
	});

	test('with two points, an orbit is a racetrack', async ({app}) => {
		await app.button('Orbit').click();
		await app.click([300, 300], [500, 300]);
		await app.press('Enter');
		await app.click([420, 340]);
		expect(await app.saved()).toEqual([wide('orbit', 80)]);
		await app.press('Escape');
		for (const [place, isOn] of [[[535, 300], 1], [[265, 300], 1], [[536, 336], 0], [[264, 264], 0]] as const) { // the last two are corners
			await app.click([...place]);
			expect([place, await app.selected()]).toEqual([place, isOn]);
			await app.press('Escape');
		}
	});

	test('an arrow only has a width if people want one', async ({app}) => {
		await app.button('Arrow').click();
		await app.click([200, 200], [400, 200]);
		await app.press('Enter');
		await app.page.mouse.move(300, 240);
		expect(await app.label()).toEqual(['Length 2.88 km', 'Width 1.15 km', 'Area 3.32 km²']);
		await app.page.mouse.move(300, 203);
		expect(await app.label()).toEqual(['Length 2.88 km']);
		await app.click([300, 203]);
		expect(await app.saved()).toEqual([{type: 'arrow', width: 0}]);

		// the lines of its head go back from the last point
		await app.press('Escape');
		await app.click([388, 193]);
		expect(await app.selected()).toBe(1);
		await app.drag([250, 200], [250, 230]); // the handle for the width is on the line while it has none
		expect(await app.saved()).toEqual([wide('arrow', 60)]);
		await app.press('Escape');
		await app.click([330, 245]); // the wide head
		expect(await app.selected()).toBe(1);
		await app.drag([250, 230], [250, 202]);
		expect(await app.saved()).toEqual([{type: 'arrow', width: 0}]);
	});

	test('its points and its width can be dragged', async ({app}) => {
		await app.load(corridor);
		await app.click([450, 310]);
		expect(await app.hasHandle(width)).toBe(true);
		await app.drag(width, [320, 350]);
		expect(await app.saved()).toEqual([wide('corridor', 100)]);
		await app.drag([600, 300], [600, 200]);
		await app.drag([400, 250], [400, 350]); // the middle, which gets another point
		expect(await app.shapes()).toEqual([[[200, 300], [400, 350], [600, 200]]]);
		await app.press('Delete');
		expect(await app.shapes()).toEqual([[[200, 300], [600, 200]]]);
		await app.drag([500, 240], [520, 340]); // the whole corridor
		expect(await app.shapes()).toEqual([[[220, 400], [620, 300]]]);
		expect(await app.events()).toBe('select update update update update update');
		for (let i = 0; i < 5; i++) { await app.press('Control+z'); }
		expect([await app.shapes(), await app.saved()]).toEqual([[corridor.points], [corridor.shape]]);
	});

	test('an app gets the clicks on them, and they can have popups', async ({app}) => {
		const line = (y: number) => [[200, y], [400, y], [600, y]];
		await app.load({...corridor, points: line(150)}, {...corridor, points: line(300), shape: {type: 'arrow', width: 30 * PIXEL}},
			{...corridor, points: line(450), shape: {type: 'arrow', width: 0}});
		await app.page.evaluate(() => {
			const clicked: string[] = [];
			draw.shapes.eachLayer((layer: any) => {
				layer.bindPopup(layer.feature.properties.name, {autoPan: false}).on('click', () => { clicked.push(layer.form.width > 0 ? 'wide' : 'thin'); });
			});
			Object.assign(window, {clicked});
		});
		const popup = app.page.locator('.leaflet-popup-content').last(); // the one before still fades out
		for (const [i, place] of ([[500, 170], [500, 310], [595, 447]] as XY[]).entries()) { // not on their lines
			await app.click(place);
			await expect(popup).toHaveText(`Shape ${i + 1}`);
			await app.press('Escape', 'Escape');
		}
		expect(await app.page.evaluate('clicked')).toEqual(['wide', 'wide', 'thin']);
		await app.click([500, 170]);
		await app.press('Delete');
		expect(await app.shapes()).toHaveLength(2);
	});

	test('where it crosses itself, it has no hole', async ({app}) => {
		const points = [[200, 200], [600, 200], [600, 450], [400, 450], [400, 100]];
		for (const type of ['corridor', 'orbit']) {
			await app.load({...corridor, points, shape: {...corridor.shape, type}});
			await app.click([400, 200]);
			expect(await app.selected()).toBe(1);
			await app.drag([410, 210], [420, 230]);
			expect(await app.shapes()).toEqual([points.map(([x, y]) => [x + 10, y + 20])]);
		}
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('Enter takes the width as it is, and the next one gets the same', async ({app}) => {
			await app.draw('Corridor', [200, 200], [400, 200]);
			expect(await app.saved()).toEqual([{type: 'corridor', width: 500}]); // a round number that's about 40 pixels
			await app.button('Corridor').click();
			await app.click([200, 300], [400, 300]);
			await app.press('Enter');
			await app.click([300, 330]);
			await app.draw('Corridor', [200, 450], [400, 450]);
			const all = await app.saved();
			expect(all[1]).toEqual(wide('corridor', 60));
			expect(all[2]).toEqual(all[1]);
			await app.page.evaluate(() => { map.setZoom(9, {animate: false}); }); // it would be 4 pixels here
			await app.draw('Corridor', [200, 200], [400, 200]);
			expect((await app.saved())[3]).toEqual({type: 'corridor', width: 5000});
		});

		test('undo goes back from the width to the points', async ({app}) => {
			await app.button('Corridor').click();
			await app.click([200, 200], [400, 200]);
			await app.press('Enter', 'Control+z');
			await expect(app.page.getByText('Place more points, or finish')).toBeVisible();
			await app.click([400, 400]);
			await app.press('Enter', 'Enter');
			expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [400, 400]]]);

			// with as many points as it may have, it would be finished again right away, so one of them goes too
			await app.page.evaluate(() => { draw.start('orbit', {maxPoints: 2}); });
			await app.click([500, 200], [700, 200]);
			await app.press('Control+z');
			await expect(app.page.getByText('Place the next point')).toBeVisible();
			await app.press('Control+y');
			await expect(app.page.getByText('Move away from the line to set the width')).toBeVisible();
			await app.press('Control+z');
			await app.click([500, 400], [500, 300]); // the last click takes the width as it is
			expect((await app.shapes())[1]).toEqual([[500, 200], [500, 400]]);
			await app.press('Control+z', 'Control+z');
			expect(await app.shapes()).toEqual([]);
		});

		test('a width that an app gives is not asked for', async ({app}) => {
			await app.page.evaluate(() => { draw.start('corridor', {width: 700}); });
			await app.click([200, 200], [400, 200]);
			await app.press('Enter');
			await app.page.evaluate(() => {
				draw.shapeOptions = {orbit: {width: 300, color: 'red'}};
				draw.start('orbit');
			});
			await app.click([200, 300], [400, 300]);
			await app.press('Enter');
			expect(await app.saved()).toEqual([{type: 'corridor', width: 700}, {type: 'orbit', width: 300}]);
			expect(await app.page.evaluate(() => [draw.tool, (draw.selected[0].options as any).color])).toEqual([null, 'red']);
		});

		test('leaving the tool while it asks for the width keeps the shape', async ({app}) => {
			await app.button('Corridor').click();
			await app.click([200, 200], [400, 200]);
			await app.button('Polygon').click();
			expect(await app.saved()).toEqual([{type: 'corridor', width: 500}]);
			await app.button('Orbit').click();
			await app.click([200, 300], [400, 300]);
			await app.press('Enter', 'Escape');
			expect(await app.saved()).toHaveLength(1);
		});

		test('the keyboard can change the width', async ({app}) => {
			await app.load(corridor);
			await app.click([450, 310]);
			const names: (string | null)[] = [];
			for (let i = 0; i < 3; i++) {
				await app.press('Tab');
				names.push(await app.page.evaluate(() => document.activeElement!.getAttribute('aria-label')));
			}
			expect(names).toEqual(['Point 1 of 2', 'Point 2 of 2', 'Width']);
			await app.press('Shift+ArrowDown', 'Shift+ArrowRight');
			expect(await app.saved()).toEqual([wide('corridor', 80)]);
			await app.press('Delete'); // the width can't be deleted, so this means the shape
			expect(await app.shapes()).toEqual([]);
		});

		test('they are the same after saving and loading, also with Leaflet\'s own method', async ({app}) => {
			await app.draw('Corridor', [200, 200], [400, 200], [300, 300]);
			await app.draw('Arrow', [450, 200], [600, 200]);
			await app.draw('Orbit', [200, 450], [500, 400], [380, 480]);
			const result = await app.page.evaluate(() => {
				const before = draw.toGeoJSON(), leaflets = draw.shapes.toGeoJSON(7);
				return {before, leaflets, after: draw.load(JSON.parse(JSON.stringify(before))).toGeoJSON()};
			});
			expect(result.after).toEqual(result.before);
			expect(result.leaflets).toEqual(result.before);
			expect(result.before.features.map(({geometry, properties}) => [geometry.type, properties.shape.type]))
				.toEqual([['LineString', 'corridor'], ['LineString', 'arrow'], ['LineString', 'orbit']]);
		});

		test('for other programs, they can be saved the way they look', async ({app}) => {
			await app.load(
				corridor, {...corridor, shape: {type: 'arrow', width: 0}}, {...corridor, shape: {type: 'arrow', width: 40 * PIXEL}},
				{...corridor, shape: {type: 'orbit', width: 60 * PIXEL}}, corridor
			);
			const features = await app.page.evaluate(() => draw.toGeoJSON({outline: true}).features.map(({id, geometry, properties}) => {
				const {type, coordinates} = geometry as any, line = type === 'Polygon' ? coordinates[0] : coordinates;
				const corners = line.map(([lng, lat]: number[]) => map.latLngToContainerPoint([lat, lng])).map((p: any) => [p.x, p.y].map(Math.round));
				return {id, type, corners, properties};
			}));
			expect(features[0]).toEqual({
				id: 1, type: 'Polygon', properties: {name: 'Shape 1'},
				corners: [[200, 270], [600, 270], [600, 330], [200, 330], [200, 270]]
			});
			expect(features[1]).toMatchObject({type: 'LineString', corners: corridor.points});
			expect(features[2]).toMatchObject({
				type: 'Polygon', corners: [[200, 280], [540, 280], [540, 260], [600, 300], [540, 340], [540, 320], [200, 320], [200, 280]]
			});
			expect(features[3].corners).toHaveLength(67);
			expect(await app.shapes()).toHaveLength(5); // nothing else changed
		});

		test('the head of a thin arrow has the same size at every zoom', async ({app}) => {
			await app.load({...corridor, shape: {type: 'arrow', width: 0}});
			const head = () => app.page.evaluate(() => {
				const lines = (draw.shapes.getLayers()[0] as any).getLatLngs() as any[][];
				return lines.slice(-2).map(line => {
					const [a, b] = line.map(p => map.latLngToContainerPoint(p));
					return Math.round(a.distanceTo(b));
				});
			});
			expect(await head()).toEqual([15, 15]);
			for (const zoom of [11, 15]) {
				await app.page.evaluate(level => { map.setZoom(level, {animate: false}); }, zoom);
				expect(await head()).toEqual([15, 15]);
			}
		});

		test('a rule for lines works for arrows and corridors too', async ({app}) => {
			await app.page.evaluate(() => { draw.start('corridor', {allowSelfIntersection: false, maxPoints: 4}); });
			await app.click([200, 200], [600, 200], [600, 400]);
			await app.page.mouse.move(400, 100);
			expect(await app.label()).toEqual(['Edges can\'t cross']);
			await app.click([400, 100], [400, 400]);
			await expect(app.page.getByText('Move away from the line to set the width')).toBeVisible(); // it has four points
			await app.press('Enter');
			await app.drag([400, 400], [400, 250], [400, 100]); // it stays below the first edge
			expect(await app.shapes()).toEqual([[[200, 200], [600, 200], [600, 400], [400, expect.closeTo(212, -1.3)]]]);
		});

		test('without a length, they are dots that people can still select and delete', async ({app}) => {
			const points = (x: number) => [[x, 300], [x, 300]];
			await app.load(
				{...corridor, points: points(200)}, {...corridor, points: points(300), shape: {type: 'arrow', width: 0}},
				{...corridor, points: points(400), shape: {type: 'arrow', width: 500}},
				{...corridor, points: points(500), shape: {type: 'orbit', width: 60 * PIXEL}}
			);
			await app.click([500, 326]);
			expect(await app.selected()).toBe(1);
			for (const x of [500, 400, 300, 200]) {
				await app.click([x + 3, 300]);
				await app.press('Escape', 'Escape');
				await app.click([x + 3, 300]);
				await app.button(/Delete/).click();
			}
			expect(await app.shapes()).toEqual([]);
		});

		test('on a flat map, the width is in the map\'s own units', async ({app}) => {
			await app.flatten();
			await app.button('Corridor').click();
			await app.click([200, 200], [400, 200]);
			await app.press('Enter');
			await app.click([300, 230]);
			expect(await app.bar()).toEqual(['Length 200', 'Width 60.0', 'Area 12,000']);
			await app.draw('Orbit', [200, 400], [400, 400]);
			expect(await app.bar()).toEqual(['Length 200', 'Width 20.0', 'Perimeter 463', 'Area 4,314']);
		});
	});
}

test.describe('with a finger', () => {
	test.use({touch: true});

	test('a corridor needs no keyboard', async ({app}) => {
		await app.button('Corridor').tap();
		await app.tap([200, 200], [400, 200]);
		await app.button('Finish').tap();
		await expect(app.page.getByText('Move away from the line to set the width')).toBeVisible();
		await app.swipe([300, 300], [300, 260]);
		expect(await app.saved()).toEqual([wide('corridor', 120)]);
		await app.swipe([250, 260], [250, 230]); // the handle for the width, a quarter of the way along
		expect(await app.saved()).toEqual([wide('corridor', 60)]);

		await app.button('Orbit').tap();
		await app.tap([500, 200], [700, 200], [700, 200], [600, 160]); // a tap on the last point finishes the line too
		expect((await app.saved())[1]).toEqual(wide('orbit', 80));
	});
});
