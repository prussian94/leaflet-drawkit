import type {Rules} from '../../src/index.ts';
import {expect, test, watch} from './app.ts';

test.use({baseURL: 'http://127.0.0.1:5188'});

for (const [leaflet, other] of [['1', '2'], ['2', '1']]) {
	test(`the demo works with Leaflet ${leaflet}`, async ({page}) => {
		test.slow(); // it loads the page four times
		const errors = watch(page);
		await page.route('https://tile.openstreetmap.org/**', route => // the tests shouldn't use their server
			route.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>'}));
		const button = (name: string) => page.getByRole('button', {name, exact: true});
		const shapes = () => page.evaluate(() => draw.toGeoJSON().features.map(f => f.geometry.type));
		const version = () => page.evaluate('L.version');
		const started = () => page.waitForFunction('window.draw');

		await page.goto(`/?leaflet=${leaflet}`);
		await button('Polygon').click();
		for (const [x, y] of [[400, 200], [600, 200], [500, 400]]) { await page.mouse.click(x, y); }
		await page.keyboard.press('Enter');
		await button('Marker').click();
		await page.mouse.click(300, 300);
		expect(await shapes()).toEqual(['Polygon', 'Point']);
		await button('Circle').click();
		await page.mouse.click(700, 300);
		await page.mouse.click(740, 300);
		expect(await shapes()).toEqual(['Polygon', 'Point', 'Point']);
		await page.keyboard.press('Delete');

		// the drawing stays when the page is loaded again, also with the other version
		await page.reload();
		await started();
		await button('Data').click();
		await expect(page.locator('#data')).toContainText('"Polygon"');
		expect(await version()).toMatch(`${leaflet}.`);
		await page.getByText(other === '1' ? '1.9' : '2.0 beta').click();
		await page.waitForURL(url => url.searchParams.get('leaflet') === other);
		await started();
		expect(await version()).toMatch(`${other}.`);
		expect(await shapes()).toEqual(['Polygon', 'Point']);

		await button('Data').click();
		await button('Clear').click();
		await expect(page.locator('#events li').first()).toHaveText(/^remove/);
		expect(await shapes()).toEqual([]);
		await page.keyboard.press('Control+z');
		expect(await shapes()).toEqual(['Polygon', 'Point']);

		// a phone that opens the demo over Wi-Fi has no clipboard
		await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined}); });
		await button('Copy').click();
		await expect(page.getByText('The text is selected.')).toBeVisible();
		expect(await page.evaluate(() => getSelection()!.toString())).toContain('"Polygon"');

		// files
		const file = (text: string) => ({name: 'my.geojson', mimeType: 'application/json', buffer: Buffer.from(text)});
		await page.locator('#file').setInputFiles(file('{"type": "LineString", "coordinates": [[29, 41], [29.1, 41.1]]}'));
		await expect(page.getByText('Opened my.geojson.')).toBeVisible();
		expect(await shapes()).toEqual(['LineString']);
		await page.locator('#file').setInputFiles(file('{"type": "Point"'));
		await expect(page.getByText('Couldn\'t open my.geojson')).toBeVisible();
		expect(await shapes()).toEqual(['LineString']);
		const download = page.waitForEvent('download');
		await button('Download').click();
		expect((await download).suggestedFilename()).toBe('drawing.geojson');

		// settings change at once, and stay
		const length = () => page.evaluate(() => {
			draw.select(draw.shapes.getLayers()[0]);
			return document.querySelector('.ldk-bar .ldk-row')!.textContent;
		});
		expect(await length()).toBe('Length 13.9 km');
		await page.getByText('Imperial').click();
		expect(await length()).toBe('Length 8.65 mi');
		await page.getByText('Dark').click();
		await page.getByText('Several').click();
		await page.getByText('Can\'t cross').click();
		await page.reload();
		await started();
		expect(await length()).toBe('Length 8.65 mi');
		expect(await page.evaluate(() => [draw.repeat, (draw.selected[0].options as Rules).allowSelfIntersection])).toEqual([true, false]);
		expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark');
		expect(await shapes()).toEqual(['LineString']);
		expect(errors).toEqual([]);
	});
}
