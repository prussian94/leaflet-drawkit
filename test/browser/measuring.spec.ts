import {expect, test, type XY} from './app.ts';

// On the test page, 200 pixels are 2.88 km. A square of that size has 8.30 km², and its edges are 11.5 km together.
const square = {type: 'Polygon', points: [[[200, 200], [400, 200], [400, 400], [200, 400], [200, 200]]]};
const whole = ['Perimeter 11.5 km', 'Area 8.30 km²'];

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a line shows its segment, its length and the position', async ({app}) => {
			await app.button('Line').click();
			expect(await app.label()).toEqual([]);
			await app.page.mouse.move(400, 300);
			expect(await app.label()).toEqual(['Position 40.99998, 28.99996']);
			await app.click([200, 300]);
			await app.page.mouse.move(400, 300);
			expect(await app.label()).toEqual(['Segment 2.88 km', 'Direction 90.0°', 'Position 40.99998, 28.99996']);
			await app.click([400, 300]);
			await app.page.mouse.move(400, 200);
			expect(await app.label()).toEqual(['Segment 1.44 km', 'Length 4.32 km', 'Direction 0.0°', 'Position 41.01294, 28.99996']);
			await app.click([400, 200]);
			await app.press('Enter');
			expect([await app.label(), await app.bar()]).toEqual([[], ['Length 4.32 km']]);
		});

		test('a polygon shows its segment, perimeter and area', async ({app}) => {
			await app.button('Polygon').click();
			await app.click([200, 200], [400, 200]);
			expect(await app.label()).toEqual(['Segment 2.88 km', 'Direction 90.0°', 'Position 41.01294, 28.99996']);
			await app.page.mouse.move(400, 400);
			expect(await app.label())
				.toEqual(['Segment 2.88 km', 'Direction 180.0°', 'Perimeter 9.84 km', 'Area 4.15 km²', 'Position 40.98703, 28.99996']);
			await app.click([400, 400], [200, 400]);
			await app.page.mouse.move(203, 203); // closes the shape
			expect(await app.label()).toEqual(['Segment 2.88 km', 'Direction 0.0°', ...whole, 'Position 41.01294, 28.96563']);
			expect(await app.bar()).toEqual([]);
			await app.click([203, 203]);
			expect([await app.label(), await app.bar()]).toEqual([[], whole]);
		});

		test('over the last point, the last segment stays instead of 0', async ({app}) => {
			await app.button('Line').click();
			await app.click([200, 200], [400, 200], [400, 400]);
			const last = ['Segment 2.88 km', 'Length 5.76 km', 'Direction 180.0°', 'Position 40.98703, 28.99996'];
			expect(await app.label()).toEqual(last);
			await app.page.mouse.move(404, 404);
			expect(await app.label()).toEqual(last);
			await app.page.mouse.move(500, 400);
			expect((await app.label()).slice(0, 2)).toEqual(['Segment 1.44 km', 'Length 7.20 km']);
			await app.page.mouse.move(900, 400); // off the map, so there's no next point
			expect(await app.label()).toEqual(last);
			await app.press('Backspace');
			expect(await app.label()).toEqual(['Segment 2.88 km', 'Direction 90.0°', 'Position 41.01294, 28.99996']);
			await app.press('Escape');
			expect([await app.label(), await app.bar()]).toEqual([[], []]);
		});

		test('a marker shows its position, also while it moves', async ({app}) => {
			await app.button('Marker').click();
			await app.page.mouse.move(400, 300);
			expect(await app.label()).toEqual(['Position 40.99998, 28.99996']);
			await app.page.mouse.move(900, 300);
			expect(await app.label()).toEqual([]);
			await app.click([400, 300]);
			expect([await app.label(), await app.bar()]).toEqual([[], ['Position 40.99998, 28.99996']]);
			await app.page.mouse.move(400, 285);
			await app.page.mouse.down();
			await app.page.mouse.move(400, 185, {steps: 3});
			expect(await app.label()).toEqual(['Position 41.01294, 28.99996']);
			await app.page.mouse.up();
			expect([await app.label(), await app.bar()]).toEqual([[], ['Position 41.01294, 28.99996']]);
		});

		test('dragging a corner shows both of its edges and the new size', async ({app}) => {
			await app.load(square);
			await app.click([300, 300]);
			expect([await app.label(), await app.bar()]).toEqual([[], whole]);
			await app.page.mouse.move(400, 200);
			await app.page.mouse.down();
			await app.page.mouse.move(400, 100, {steps: 3});
			const larger = ['Perimeter 13.3 km', 'Area 10.4 km²'];
			expect(await app.label()).toEqual(['Segment 3.22 km · 4.32 km', ...larger, 'Position 41.02589, 28.99996']);
			expect(await app.bar()).toEqual([...larger, 'Position 41.02589, 28.99996']); // that's the corner
			await app.press('Escape');
			expect([await app.label(), await app.bar()]).toEqual([[], whole]);
			await app.page.mouse.up();

			await app.drag([400, 200], [400, 100]);
			expect([await app.label(), await app.bar()]).toEqual([[], [...larger, 'Position 41.02589, 28.99996']]);
			await app.press('Control+z');
			expect(await app.bar()).toEqual([...whole, 'Position 41.01294, 28.99996']);
			await app.press('Escape');
			expect(await app.bar()).toEqual(whole);
			await app.click([700, 500]);
			expect(await app.bar()).toEqual([]);
		});

		test('the end of a line has a single edge', async ({app}) => {
			await app.load({type: 'LineString', points: [[200, 200], [400, 200]]});
			await app.click([300, 200]);
			await app.page.mouse.move(400, 200);
			await app.page.mouse.down();
			await app.page.mouse.move(400, 400, {steps: 3});
			expect(await app.label()).toEqual(['Segment 4.07 km', 'Position 40.98703, 28.99996']); // its length would be the same
			await app.page.mouse.up();
			expect(await app.bar()).toEqual(['Length 4.07 km', 'Position 40.98703, 28.99996']);
		});

		test('the arrow keys update the size, and screen readers wait until the key is up', async ({app}) => {
			await app.load(square);
			await app.click([300, 300], [400, 200]);
			const heard = () => app.page.locator('.ldk-status').textContent();
			expect(await heard()).toBe('Perimeter 11.5 km, Area 8.30 km², Position 41.01294, 28.99996');
			await app.page.keyboard.down('Shift');
			for (let i = 0; i < 10; i++) { await app.page.keyboard.down('ArrowUp'); }
			expect((await app.bar()).slice(0, 2)).toEqual(['Perimeter 13.3 km', 'Area 10.4 km²']);
			expect([(await heard())?.slice(0, 17), await app.label()]).toEqual(['Perimeter 11.5 km', []]);
			await app.page.keyboard.up('ArrowUp');
			await app.page.keyboard.up('Shift');
			expect(await heard()).toMatch(/^Perimeter 13.3 km, Area 10.4 km²/);
		});

		test('the label stays on the map, and off the pointer and the bar', async ({app}) => {
			await app.button('Polygon').click();
			await app.click([300, 200], [400, 200], [400, 300]);
			const places: XY[] = [[400, 100], [70, 5], [795, 5], [795, 450], [70, 595], [400, 450], [500, 520], [250, 500]];
			for (const [x, y] of places) {
				await app.page.mouse.move(x, y);
				const problems = await app.page.evaluate(([x, y]) => {
					const box = (name: string) => document.querySelector(name)!.getBoundingClientRect();
					const a = box('.ldk-label'), b = box('.ldk-bar');
					return [
						...a.width && a.left >= 0 && a.top >= 0 && a.right <= 800 && a.bottom <= 600 ? [] : ['not on the map'],
						...a.left <= x && a.right >= x && a.top <= y && a.bottom >= y ? ['on the pointer'] : [],
						...a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top ? ['on the bar'] : []
					];
				}, [x, y]);
				expect(problems, `at ${x}, ${y}`).toEqual([]);
			}
		});

		test('a corner under the numbers can still be moved', async ({app}) => {
			await app.load({type: 'Polygon', points: [[[300, 300], [500, 300], [400, 550], [300, 300]]]});
			await app.click([400, 400]);
			const box = (await app.page.locator('.ldk-bar').boundingBox())!;
			expect(box.y < 550 && box.y + box.height > 550 && box.x < 400 && box.x + box.width > 400).toBe(true);
			await app.drag([400, 550], [400, 450]);
			expect(await app.shapes()).toEqual([[[300, 300], [500, 300], [400, 450]]]);
		});

		test('the units can change at any time', async ({app}) => {
			await app.load(square);
			await app.click([300, 300]);
			await app.page.evaluate(() => { draw.units = 'imperial'; });
			expect(await app.bar()).toEqual(['Perimeter 7.16 mi', 'Area 3.21 mi²']);
			await app.button('Line').click();
			await app.click([200, 300]);
			await app.page.mouse.move(400, 300);
			await app.page.evaluate(() => { draw.units = 'nautical'; });
			expect(await app.label()).toEqual(['Segment 1.56 NM', 'Direction 90.0°', 'Position 40.99998, 28.99996']);
			await app.page.evaluate(() => { draw.units = {length: meters => `${Math.round(meters / 100)} blocks`}; });
			expect(await app.label()).toEqual(['Segment 29 blocks', 'Direction 90.0°', 'Position 40.99998, 28.99996']);

			const error = await app.page.evaluate(() => {
				try { (draw as any).units = 'miles'; } catch (e) { return (e as Error).message; }
				return '';
			});
			expect(error).toBe('Unknown units "miles". Known units: metric, imperial, nautical.');
			expect((await app.label())[0]).toBe('Segment 29 blocks');
		});

		test('an app can choose what shows, or turn it off', async ({app}) => {
			await app.restart({measurements: ['area', 'segment'], text: {area: 'Alan'}, units: 'nautical'});
			await app.button('Polygon').click();
			await app.click([200, 200], [400, 200]);
			await app.page.mouse.move(400, 400);
			expect(await app.label()).toEqual(['Alan 1.21 NM²', 'Segment 1.56 NM']);
			await app.click([400, 400]);
			await app.press('Enter');
			expect(await app.bar()).toEqual(['Alan 1.21 NM²']);

			await app.restart({measurements: false});
			await app.load(square);
			await app.click([300, 300]);
			await expect(app.page.locator('.ldk-bar')).toBeHidden();
			await app.button('Line').click();
			await app.click([200, 200]);
			await app.page.mouse.move(400, 400);
			await expect(app.page.locator('.ldk-label')).toBeHidden();
		});

		test('gives the numbers to the app', async ({app}) => {
			const line = {type: 'LineString', points: [[200, 300], [400, 300]]};
			await app.load(square, line, {type: 'Point', points: [400, 300]});
			const [polygon, path, marker] = await app.page.evaluate(() => draw.shapes.getLayers().map(l => draw.measure(l)));
			expect(Object.keys(polygon)).toEqual(['perimeter', 'area']);
			expect(polygon.area).toBeCloseTo(8.3e6, -5);
			expect(Object.entries(path)).toEqual([['length', expect.closeTo(2881, 0)]]);
			expect(marker.position).toMatchObject({lat: expect.closeTo(41, 3), lng: expect.closeTo(29, 3)});
		});

		test('numbers follow the language of the page', async ({app}) => {
			for (const [lang, text] of [['de', 'Length 2,88 km'], ['en_US', 'Length 2.88 km']]) { // the second one isn't valid
				await app.page.evaluate(value => { document.documentElement.lang = value; }, lang);
				await app.restart({});
				await app.load({type: 'LineString', points: [[200, 300], [400, 300]]});
				await app.click([300, 300]);
				expect(await app.bar()).toEqual([text]);
			}
		});

		test('a flat map has plain numbers', async ({app}) => {
			await app.flatten();
			await app.button('Polygon').click();
			await app.click([200, 200], [400, 200]);
			await app.page.mouse.move(400, 400);
			expect(await app.label()).toEqual(['Segment 200', 'Direction 180.0°', 'Perimeter 683', 'Area 20,000', 'Position 400.00, 200.00']);
		});

		test.describe('with animations', () => {
			test.use({animate: true});

			test('the label hides while the map zooms, and is right afterwards', async ({app}) => {
				await app.button('Line').click();
				await app.click([200, 300]);
				await app.page.mouse.move(600, 300);
				expect((await app.label())[0]).toBe('Segment 5.76 km');
				await app.page.evaluate(() => { map.zoomIn(); });
				await expect(app.page.locator('.ldk-label')).toBeHidden();
				await app.page.mouse.move(602, 300);
				await app.page.mouse.move(600, 300);
				await expect(app.page.locator('.ldk-label')).toBeVisible();
				expect((await app.label())[0]).toBe('Segment 4.32 km'); // the first point is off the map now, 300 pixels away
			});
		});

		test.describe('with a finger', () => {
			test.use({touch: true});

			test('the numbers are in the bar while drawing', async ({app}) => {
				await app.button('Polygon').tap();
				expect(await app.bar()).toEqual([]);
				await app.tap([200, 200], [400, 200], [400, 400]);
				expect([await app.label(), await app.bar()])
					.toEqual([[], ['Segment 2.88 km', 'Direction 180.0°', 'Perimeter 9.84 km', 'Area 4.15 km²', 'Position 40.98703, 28.99996']]);
				await expect(app.page.getByText('Place more points, or finish')).toBeVisible();
				await app.page.locator('.ldk-bar').getByRole('button', {name: 'Undo'}).tap();
				expect(await app.bar()).toEqual(['Segment 2.88 km', 'Direction 90.0°', 'Position 41.01294, 28.99996']);
				await app.tap([400, 400], [200, 400]);
				await app.button('Finish').tap();
				expect(await app.bar()).toEqual(whole);
			});

			test('the buttons stay in place, so that Undo can be tapped again and again', async ({app}) => {
				await app.button('Polygon').tap();
				await app.tap([200, 200], [400, 200], [400, 400], [300, 450]);
				const bar = app.page.locator('.ldk-bar'), undo = bar.getByRole('button', {name: 'Undo'});
				const {x, y} = (await undo.boundingBox())!, {width} = (await bar.boundingBox())!;
				for (let left = 3; left >= 0; left--) {
					await app.tap([x + 5, y + 5]);
					const now = (await undo.boundingBox())!;
					expect(Math.hypot(now.x - x, now.y - y)).toBeLessThan(0.5); // browsers round widths a little
					expect(await app.bar()).toHaveLength([0, 1, 3, 5][left]);
				}
				await app.button('Marker').tap(); // the next drawing starts with a small bar again
				expect((await bar.boundingBox())!.width).toBeLessThan(width * 0.75); // how wide it is depends on the font
			});

			test('the label is above the finger while it drags', async ({app}) => {
				await app.load(square);
				await app.tap([300, 300]);
				await app.page.evaluate(() => {
					const seen: [string, number][] = [];
					draw.on('change', () => {
						const label = document.querySelector('.ldk-label')!;
						seen.push([label.textContent, label.getBoundingClientRect().bottom]);
					});
					Object.assign(window, {seen});
				});
				await app.swipe([400, 200], [400, 260], [400, 300]);
				const seen = await app.page.evaluate('seen') as [string, number][];
				expect(seen.length).toBeGreaterThan(3);
				const [text, bottom] = seen[seen.length - 1];
				expect(text).toContain('Segment 3.22 km · 1.44 km');
				expect(bottom).toBeLessThan(280);
				expect(await app.label()).toEqual([]);
			});

			test('without our toolbar there is no bar, so the label shows the numbers', async ({app}) => {
				await app.page.evaluate(() => {
					buttons.remove();
					draw.start('line');
				});
				await app.tap([200, 300], [400, 300]);
				expect(await app.label()).toEqual(['Segment 2.88 km', 'Direction 90.0°', 'Position 40.99998, 28.99996']);
				await app.page.evaluate(() => { draw.finish(); });
				expect(await app.label()).toEqual([]);
			});
		});
	});
}
