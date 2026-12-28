import {everywhere, expect, test, type App} from './app.ts';

// Everything without a mouse: only keys from start to end.

const square = {type: 'Polygon', points: [[[300, 200], [500, 200], [500, 400], [300, 400], [300, 200]]]};
const other = {type: 'Polygon', points: [[[450, 300], [600, 300], [600, 450], [450, 450], [450, 300]]]};
const line = {type: 'LineString', points: [[100, 100], [200, 150]]};

/** Starts a tool with its button, as someone does who only has a keyboard. */
async function start(app: App, tool: string): Promise<void> {
	await app.button(tool).focus();
	await app.press('Shift'); // browsers show the focus only after a key, and that's how we know that there's a keyboard
	await app.page.keyboard.press('Enter');
}
const repeat = (key: string, count: number): string[] => Array.from({length: count}, () => key);
const keys = (app: App) => app.page.locator('.ldk-keys');
const spoken = (app: App) => app.page.locator('.ldk-status');
const cross = (app: App) => app.page.locator('.ldk-cross');
const isFocused = (app: App) => app.page.evaluate(() => document.activeElement === map.getContainer());

everywhere(() => {
	test('a polygon can be drawn with the arrow keys', async ({app}) => {
		await start(app, 'Polygon');
		await expect(cross(app)).toBeVisible(); // in the middle of the map
		await expect(keys(app)).toHaveText('Arrow keys move the cross, Enter clicks there');
		expect(await isFocused(app)).toBe(true);
		await app.press('Enter', 'Shift+ArrowRight', 'Shift+ArrowRight', 'Enter', 'Shift+ArrowDown', 'ArrowDown', 'ArrowDown', 'Space');
		expect(await app.label()).toContain('Segment 1.01 km');
		expect(await app.shapes()).toEqual([]);
		await app.press('Enter'); // a second time at the same place finishes it
		expect(await app.shapes()).toEqual([[[400, 300], [500, 300], [500, 370]]]);
		expect([await app.selected(), await app.events()]).toEqual([1, 'tool tool create select']);
		await expect(cross(app)).toBeHidden();
	});

	test('every kind of shape can be drawn with the arrow keys', async ({app}) => {
		const far = ['Shift+ArrowRight', 'Shift+ArrowRight', 'Enter'], down = ['Shift+ArrowDown', 'Enter'], finish = ['Enter'];
		const ways: [string, string, string[]][] = [
			['Line', 'line', [...far, ...finish]], ['Polygon', 'polygon', [...far, ...down, ...finish]], ['Rectangle', 'rectangle', ['Shift+ArrowDown', ...far]],
			['Circle', 'circle', far], ['Ellipse', 'ellipse', ['Shift+ArrowDown', ...far]], ['Arc', 'arc', [...far, ...down]],
			['Sector', 'sector', [...far, 'Shift+ArrowRight', ...down]], ['Arrow', 'arrow', [...far, ...finish, ...down]],
			['Corridor', 'corridor', [...far, ...finish, ...down]], ['Orbit', 'orbit', [...far, ...finish, ...down]], ['Marker', 'marker', []],
			['Dot', 'circleMarker', []], ['Marker group', 'multiPoint', [...far, ...finish]], ['Text', 'text', ['H', 'i', 'Enter']]
		];
		for (const [tool, type, rest] of ways) {
			await app.page.evaluate(() => { draw.clear(); log.length = 0; });
			await start(app, tool);
			await app.press('Enter', ...rest);
			const made = await app.page.evaluate(() => [draw.tool, log.filter(([name]) => name === 'create').length]);
			expect([tool, ...made]).toEqual([tool, null, 1]);
			const shapes = await app.page.evaluate(() => { const e: string[] = []; draw.once('remove', ({shape}) => e.push(shape)); draw.remove(); return e; });
			expect(shapes).toEqual([type]);
		}
	});

	test('the cross starts at the last point, and the mouse takes over again', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200]);
		await app.page.mouse.move(990, 300); // off the map
		await expect(cross(app)).toBeHidden();
		await app.press('ArrowRight', 'Shift+ArrowRight', 'ArrowDown', 'Enter');
		await app.page.mouse.move(300, 300);
		await expect(cross(app)).toBeHidden();
		await expect(keys(app)).toBeHidden();
		await app.click([300, 300]);
		await app.press('Enter');
		expect(await app.shapes()).toEqual([[[200, 200], [250, 210], [300, 300]]]);
	});

	test('with a mouse on the map, the arrow keys pan it as always', async ({app}) => {
		const center = () => app.page.evaluate(() => map.getCenter().lng);
		const before = await center();
		await app.button('Rectangle').click();
		await app.page.mouse.move(300, 300);
		await app.press('ArrowRight');
		await expect.poll(center).toBeGreaterThan(before);
		await expect(cross(app)).toBeHidden();
	});

	test('the map follows the cross, and the cross stays at its place when the map zooms', async ({app}) => {
		await start(app, 'Line');
		await app.press('Enter', ...repeat('Shift+ArrowRight', 20));
		const at = () => app.page.evaluate(() => {
			const {left, top, width} = document.querySelector('.ldk-cross')!.getBoundingClientRect();
			return [left + width / 2, top + width / 2].map(Math.round);
		});
		expect((await at())[0]).toBe(750);
		await app.press('Enter', '-');
		await expect.poll(() => app.page.evaluate(() => map.getZoom())).toBe(12);
		await app.press('Enter', 'Enter'); // the cross is still on the last point
		const [length] = await app.page.evaluate(() => draw.toGeoJSON().features.map(f => f.geometry.type === 'LineString' && f.geometry.coordinates.length));
		expect(length).toBe(2);
		expect((await app.size()).length).toBeCloseTo(1000 * 14.406, -2);
	});

	test('numbers and keys work together, and Escape stops', async ({app}) => {
		await start(app, 'Line');
		await app.press('Enter', '5', '0', '0', 'Tab', '9', '0', 'Enter');
		expect(await isFocused(app)).toBe(true);
		await app.press('Shift+ArrowDown', 'Enter', 'Enter');
		const [[a, b, c]] = await app.shapes() as [number, number][][];
		expect([a, b, c]).toEqual([[400, 300], [435, 300], [435, 350]]);
		await start(app, 'Marker');
		await app.press('ArrowUp', 'Escape');
		await expect(cross(app)).toBeHidden();
		expect(await app.shapes()).toHaveLength(1);
	});

	test('with `repeat`, the cross stays for the next shape', async ({app}) => {
		await app.restart({repeat: true});
		await start(app, 'Marker');
		await app.press('Enter', 'Shift+ArrowRight', 'Enter');
		expect(await app.shapes()).toEqual([[[400, 300]], [[450, 300]]]);
		await expect(cross(app)).toBeVisible();
	});

	test('Tab gets to a shape, the arrow keys choose another one, and Enter selects it', async ({app}) => {
		await app.load(square, line, other);
		await app.page.evaluate(() => { map.getContainer().focus(); });
		await app.press('Tab');
		await expect(app.button('Polygon, 1 of 3')).toBeFocused();
		await expect(keys(app)).toHaveText('Arrow keys choose a shape, Enter selects it');
		await app.press('ArrowRight');
		await expect(app.button('Line, 2 of 3')).toBeFocused();
		await expect(spoken(app)).toHaveText('Line, 2 of 3');
		await app.press('ArrowUp', 'ArrowUp');
		await expect(app.button('Polygon, 3 of 3')).toBeFocused();
		expect(await app.events()).toBe('');
		await app.press('Enter');
		await expect(app.button('Point 1 of 4')).toBeFocused();
		await expect(keys(app)).toBeHidden();
		await app.press('ArrowRight');
		expect((await app.shapes())[2][0]).toEqual([451, 300]);
		await app.press('Escape', 'Escape');
		expect(await app.selected()).toBe(0);
		await app.press('Tab');
		await expect(app.button('Polygon, 3 of 3')).toBeFocused();
	});

	test('after its last point, the arrow keys move the whole shape', async ({app}) => {
		await app.load(line);
		await app.page.evaluate(() => { map.getContainer().focus(); });
		await app.press('Tab', 'Enter', 'Tab', 'Tab');
		await expect(app.button('Whole shape')).toBeFocused();
		await expect(keys(app)).toHaveText('Arrow keys move it');
		for (let i = 0; i < 5; i++) { await app.page.keyboard.down('ArrowRight'); }
		await app.page.keyboard.up('ArrowRight');
		await app.press('Shift+ArrowDown');
		expect(await app.shapes()).toEqual([[[105, 110], [205, 160]]]);
		expect(await app.events()).toBe('select update update');
		await app.press('Shift+Tab');
		await expect(app.button('Point 1 of 2')).toBeFocused();
		await app.press('Tab', 'Tab', 'Delete'); // the shape, and not its last point
		expect(await app.shapes()).toEqual([]);
		expect(await isFocused(app)).toBe(true);
	});

	test('the map moves to a shape that is outside of it', async ({app}) => {
		await app.load(square, {type: 'Point', points: [2000, 300]});
		await app.page.evaluate(() => { map.getContainer().focus(); });
		await app.press('Tab', 'ArrowRight');
		await expect.poll(async () => (await app.shapes())[1][0]![0]).toBeLessThan(800);
		await app.press('Enter', 'ArrowDown');
		expect(await app.events()).toBe('select update');
	});

	test('shapes can be cut and merged with the keyboard', async ({app}) => {
		await app.load(square, line, other);
		await start(app, 'Merge');
		await expect(keys(app)).toHaveText('Arrow keys choose a shape, Enter selects it');
		await expect(cross(app)).toBeHidden();
		await app.press('ArrowRight', 'Enter');
		await app.press('ArrowRight');
		await expect(spoken(app)).toHaveText('Polygon, 1 of 1'); // the line isn't something to merge with
		await app.press('Enter', 'Enter');
		expect(await app.page.evaluate(() => [draw.tool, draw.shapes.getLayers().length])).toEqual([null, 2]);
		expect((await app.shapes())[0]).toHaveLength(8);
	});

	test('nothing on the map takes the keys if shapes can\'t be edited', async ({app}) => {
		await app.restart({editable: false});
		await app.load(square);
		await app.page.evaluate(() => { map.getContainer().focus(); });
		await app.press('Tab');
		await expect(app.page.locator('.ldk-picker')).toBeHidden();
	});
});

for (const leaflet of ['1', '2'] as const) test.describe(`Leaflet ${leaflet}, for screen readers`, () => {
	test.use({leaflet});

	test('the map says what it is while people draw, and where the cross is', async ({app}) => {
		const about = () => app.page.evaluate(() => ['role', 'aria-label', 'aria-description'].map(name => map.getContainer().getAttribute(name)));
		const before = await about();
		await start(app, 'Line');
		expect(await about()).toEqual(['application', 'Map', 'Arrow keys move the cross, Enter clicks there']);
		await app.press('ArrowRight');
		await expect(spoken(app)).toHaveText(/^Position 4[01]\.\d{5}, 29\.001[67]\d$/);
		await app.press('Enter', 'Shift+ArrowUp');
		await expect(spoken(app)).toHaveText(/^Segment 720 m, Direction 0\.0°, Position /);
		await app.press('Escape');
		expect(await about()).toEqual(before); // Leaflet 2 has set some of it
	});

	test('what the app says about its map stays', async ({app}) => {
		await app.page.evaluate(() => { map.getContainer().setAttribute('aria-label', 'Our offices'); });
		await start(app, 'Line');
		await expect(app.page.getByRole('application', {name: 'Our offices'})).toBeFocused();
		await app.press('Escape');
		expect(await app.page.evaluate(() => map.getContainer().getAttribute('aria-label'))).toBe('Our offices');
	});

	test('each handle is announced', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.press('Tab', 'Tab');
		await expect(spoken(app)).toHaveText('Point 2 of 4');
	});
});
