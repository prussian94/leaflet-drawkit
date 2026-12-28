import {everywhere, expect, test} from './app.ts';

// Several markers that are one shape. In GeoJSON, that's a MultiPoint.

const points = [[200, 300], [400, 200], [600, 300]];
const group = {type: 'MultiPoint', points};

everywhere(() => {
	test('each click adds a marker to the group', async ({app}) => {
		await app.button('Marker group').click();
		await app.click([200, 300], [400, 200], [600, 300]);
		await app.press('Control+z', 'Control+y');
		expect(await app.events()).toBe('tool');
		await app.click([600, 300]); // on the last one
		expect(await app.shapes()).toEqual([points]);
		expect(await app.events()).toBe('tool tool create select');
		expect(await app.drafts()).toBe(0); // the drafts are gone
		expect(await app.page.evaluate(() => map.getPane('markerPane')?.childElementCount)).toBe(3);
	});

	test('each marker can be dragged and deleted', async ({app}) => {
		await app.load(group);
		await app.drag([400, 180], [450, 230]); // nothing was selected before
		expect(await app.shapes()).toEqual([[[200, 300], [450, 250], [600, 300]]]);
		expect([await app.selected(), await app.events()]).toEqual([1, 'select update']);
		await app.press('ArrowRight', 'Delete');
		expect(await app.shapes()).toEqual([[[200, 300], [600, 300]]]);
		await app.press('Control+z', 'Control+z', 'Control+z');
		expect(await app.shapes()).toEqual([points]);
		await app.click([600, 285]);
		await expect(app.button('Delete point')).toBeVisible();
		await app.press('Delete', 'Delete');
		await expect(app.button('Delete shape')).toBeVisible(); // a group needs one
		await app.press('Delete');
		expect(await app.shapes()).toEqual([]);
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a click on any marker selects the group', async ({app}) => {
			await app.load(group, {type: 'Point', points: [300, 450]});
			await app.click([600, 285]);
			expect(await app.selected()).toBe(1);
			expect(await app.page.evaluate(() => draw.selected[0] === draw.shapes.getLayers()[0])).toBe(true);
			await app.click([300, 435]);
			expect(await app.page.evaluate(() => draw.selected[0] === draw.shapes.getLayers()[1])).toBe(true);
			await app.click([700, 500]);
			expect(await app.selected()).toBe(0);
			expect(await app.events()).toBe('select select select');
		});

		test('the arrow keys move one marker after the other', async ({app}) => {
			await app.load(group);
			await app.click([400, 180]);
			await expect(app.button('Point 2 of 3')).toBeFocused(); // the one that was clicked
			await app.press('ArrowLeft', 'Shift+Tab', 'Shift+ArrowUp');
			expect(await app.shapes()).toEqual([[[200, 290], [399, 200], [600, 300]]]);
		});

		test('the app gets clicks on the markers too, to open a popup for example', async ({app}) => {
			await app.load(group);
			await app.page.evaluate(() => {
				const [group] = draw.shapes.getLayers();
				let count = 0;
				group.bindPopup('Hello').on('click', () => { count++; });
				Object.assign(window, {clicks: () => count});
			});
			for (const [x, y] of [[400, 180], [600, 285]] as const) {
				await app.click([x, y]);
				await expect(app.page.locator('.leaflet-popup')).toHaveCount(1);
				expect(await app.selected()).toBe(1);
			}
			expect(await app.page.evaluate('clicks()')).toBe(2);
		});

		test('they are the same after saving and loading, also with Leaflet\'s own method', async ({app}) => {
			await app.load(group);
			const result = await app.page.evaluate(() => {
				const before = draw.toGeoJSON(), leaflets = draw.shapes.toGeoJSON(7);
				return {before, leaflets, after: draw.load(JSON.parse(JSON.stringify(before))).toGeoJSON(), outline: draw.toGeoJSON({outline: true})};
			});
			expect(result.after).toEqual(result.before);
			expect(result.leaflets).toEqual(result.before);
			expect(result.outline).toEqual(result.before);
			expect(result.before.features[0]).toMatchObject({id: 1, geometry: {type: 'MultiPoint'}, properties: {name: 'Shape 1'}});
		});

		test('an app gives all its markers the same options, and can make one itself', async ({app}) => {
			const seen = await app.page.evaluate(() => {
				const {MultiPoint} = Drawkit, group = new MultiPoint([[41, 29], [41.01, 29.01]], {title: 'Stop', opacity: 0.5});
				draw.add(group);
				group.setLatLngs([[41, 29], [41.01, 29.01], [41.02, 29.02]]);
				const icons = [...document.querySelectorAll<HTMLElement>('.leaflet-marker-icon')].map(icon => [icon.title, icon.style.opacity]);
				group.setLatLngs([[41.03, 29.03]]);
				return {icons, left: document.querySelectorAll('.leaflet-marker-icon').length, places: group.getLatLngs().map(({lat, lng}) => [lat, lng])};
			});
			expect(seen).toEqual({icons: [['Stop', '0.5'], ['Stop', '0.5'], ['Stop', '0.5']], left: 1, places: [[41.03, 29.03]]});
		});

		test('with maxPoints, the last marker finishes the group', async ({app}) => {
			await app.page.evaluate(() => { draw.start('multiPoint', {maxPoints: 2}); });
			await app.click([200, 300], [400, 200], [600, 300]);
			expect(await app.shapes()).toEqual([[[200, 300], [400, 200]]]);
		});
	});
}

test.describe('with a finger', () => {
	test.use({touch: true});

	test('a finger has to select the group before it can move a marker', async ({app}) => {
		await app.load(group);
		await app.swipe([400, 180], [430, 210]); // this moves the map
		const [first] = await app.shapes();
		expect([await app.events(), first[0]]).toEqual(['', [230, 330]]);
		await app.tap([430, 210]);
		await app.swipe([430, 210], [430, 300]);
		expect(await app.shapes()).toEqual([[[230, 330], [430, 320], [630, 330]]]);
	});
});
