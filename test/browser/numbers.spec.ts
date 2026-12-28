import {expect, PIXEL, test, type App} from './app.ts';

/** The field with this name. */
const field = (app: App, name: string) => app.page.locator('.ldk-bar').getByRole('textbox', {name, exact: true});

/** Types over what's in the field that has the focus. */
const type = async (app: App, ...texts: string[]) => {
	for (const [i, text] of texts.entries()) {
		if (i) { await app.press('Tab'); }
		await app.page.keyboard.type(text);
	}
};

const focused = (app: App) => app.page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute('aria-label'));
const square = {type: 'Polygon', points: [[[200, 200], [400, 200], [400, 400], [200, 400], [200, 200]]]};
const rectangle = {type: 'Polygon', points: [[[200, 400], [200, 200], [400, 200], [400, 400], [200, 400]]], shape: {type: 'rectangle'}};

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a rectangle of 500 by 200 meters at 30 degrees', async ({app}) => {
			await app.button('Rectangle').click();
			await app.click([300, 300]);
			await app.page.mouse.move(420, 380);
			await type(app, '500', '200', '30');
			expect(await app.bar()).toEqual(['Width 500 m', 'Height 200 m', 'Rotation 30']);
			await app.press('Enter');
			expect(await app.size()).toMatchObject({
				width: expect.closeTo(500, 5), height: expect.closeTo(200, 5), rotation: expect.closeTo(30, 5), area: expect.closeTo(1e5, -2)
			});
			// the first corner stays, and the mouse says to which side it goes
			const [corners] = await app.shapes(), box = {x: 500 / PIXEL, y: 200 / PIXEL}, [cos, sin] = [Math.cos(Math.PI / 6), 0.5];
			expect(corners[1]).toEqual([300, 300]);
			expect(corners[3]).toEqual([Math.round(300 + box.x * cos - box.y * sin), Math.round(300 + box.x * sin + box.y * cos)]);
			expect(await app.events()).toBe('tool tool create select');
			await app.press('Control+z');
			expect(await app.shapes()).toEqual([]);
		});

		test('a rectangle with a size from the app takes one click, for its center', async ({app}) => {
			await app.page.evaluate(() => { draw.start('rectangle', {width: 500, height: 200}); });
			await app.click([400, 300]);
			expect(await app.size()).toMatchObject({width: expect.closeTo(500, 5), height: expect.closeTo(200, 5)});
			const [corners] = await app.shapes(), [a, , c] = corners as number[][];
			expect([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]).toEqual([expect.closeTo(400, 0), expect.closeTo(300, 0)]);
		});

		test('what is typed stays, and the mouse decides about the rest', async ({app}) => {
			await app.button('Rectangle').click();
			await app.click([300, 300]);
			await app.page.mouse.move(400, 350);
			await type(app, '1 km');
			await app.page.mouse.move(250, 200);
			expect(await app.label()).toEqual([
				'Width 1.00 km', 'Height 1.44 km', 'Perimeter 4.88 km', 'Area 1.44 km²', expect.stringMatching(/^Position/)
			]);
			expect((await app.bar()).slice(0, 2)).toEqual(['Width 1 km', 'Height 1.44 km']);
			await app.click([250, 200]);
			const [[a, , c]] = await app.shapes(), side = Math.round(1000 / PIXEL);
			expect([a, c]).toEqual([[300 - side, 300], [300, 200]]);
		});

		test('the label says where the corner is, and not where the mouse is', async ({app}) => {
			const corner = (x: number, y: number) => app.page.evaluate(([x, y]) => {
				const {lat, lng} = map.containerPointToLatLng([x, y]);
				return `Position ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
			}, [x, y]);
			await app.button('Rectangle').click();
			await app.click([300, 300]);
			await app.page.mouse.move(400, 350);
			expect((await app.label()).at(-1)).toBe(await corner(400, 350));
			await type(app, `${50 * PIXEL}`);
			expect((await app.label()).at(-1)).toBe(await corner(350, 350));
			await app.press('Escape');
			await app.page.keyboard.down('Shift');
			await app.page.mouse.move(400, 360);
			expect((await app.label()).at(-1)).toBe(await corner(400, 400));
			await app.page.keyboard.up('Shift');
			await app.click([400, 350]);

			await app.page.mouse.move(400, 350); // and the same for a selected one
			await app.page.mouse.down();
			await app.page.keyboard.down('Shift');
			await app.page.mouse.move(500, 360, {steps: 2});
			expect((await app.label()).at(-1)).toBe(await corner(500, 400));
			await app.page.mouse.up();
			await app.page.keyboard.up('Shift');
		});

		test('Escape first takes back what was typed, and then the drawing', async ({app}) => {
			await app.button('Circle').click();
			await app.click([400, 300]);
			await app.page.mouse.move(500, 300);
			await type(app, '250');
			expect(await app.label()).toContain('Radius 250 m');
			await app.press('Escape');
			expect([await app.label(), await focused(app)]).toEqual([expect.arrayContaining(['Radius 1.44 km']), 'map']);
			await app.press('Escape');
			expect(await app.page.evaluate(() => draw.tool)).toBeNull();
		});

		test('deleting a number lets the mouse decide again', async ({app}) => {
			await app.button('Circle').click();
			await app.click([400, 300]);
			await app.page.mouse.move(500, 300);
			await type(app, '250');
			await app.press('Backspace', 'Backspace', 'Backspace');
			expect(await app.label()).toContain('Radius 1.44 km');
			await expect(field(app, 'Radius')).toHaveValue('');
			await expect(field(app, 'Radius')).toHaveAttribute('aria-invalid', 'false');
			await app.press('Enter');
			expect((await app.saved())[0].radius).toBeCloseTo(100 * PIXEL, -1);
		});

		test('what no shape can have is marked, and changes nothing', async ({app}) => {
			await app.button('Rectangle').click();
			await app.click([300, 300]);
			await app.page.mouse.move(400, 350);
			for (const text of ['0', '-5', '12 apples', '90000 km']) {
				await field(app, 'Width').or(app.page.locator('#map')).last().press('5');
				await field(app, 'Width').fill(text);
				await expect(field(app, 'Width')).toHaveAttribute('aria-invalid', 'true');
				expect(await app.label()).toContain('Width 1.44 km');
				await app.press('Enter'); // does nothing then
				expect([await app.shapes(), await focused(app)]).toEqual([[], 'Width']);
			}
		});

		test('a line goes on by length and direction', async ({app}) => {
			await app.button('Line').click();
			await app.click([300, 300]);
			await app.page.mouse.move(350, 250);
			await type(app, '1440.6', '90');
			await app.press('Enter');
			expect(await focused(app)).toBe('map');
			await type(app, '720.3', '180');
			await app.press('Enter');
			await type(app, '720.3'); // straight to where the mouse is
			await app.page.mouse.move(300, 350);
			await app.press('Enter', 'Enter');
			expect(await app.shapes()).toEqual([[[300, 300], [400, 300], [400, 350], [350, 350]]]);
			const lengths = await app.page.evaluate(() => {
				const points: any[] = (draw.selected[0] as any).getLatLngs();
				return points.slice(1).map((p, i) => map.distance(points[i], p));
			});
			expect(lengths).toEqual([expect.closeTo(1440.6, 5), expect.closeTo(720.3, 5), expect.closeTo(720.3, 5)]);
		});

		test('each point can have a position too', async ({app}) => {
			await app.button('Polygon').click();
			await type(app, '41.01, 28.99');
			expect(await app.bar()).toEqual(['Position 41.01, 28.99']);
			await app.press('Enter');
			await field(app, 'Position').fill('41.01N 29.01E');
			await app.press('Enter');
			await field(app, 'Position').fill('40° 59\' 24", 29');
			expect((await app.bar())[0]).toBe('Segment 2.38 km'); // the other numbers follow
			await app.press('Enter', 'Enter');
			const [{geometry}] = await app.page.evaluate(() => draw.toGeoJSON().features);
			expect(geometry).toEqual({type: 'Polygon', coordinates: [[[28.99, 41.01], [29.01, 41.01], [29, 40.99], [28.99, 41.01]]]});
		});

		test('a marker goes to a position, and the map follows', async ({app}) => {
			await app.button('Marker').click();
			await type(app, '41.2 29.3');
			await app.press('Enter');
			const [{geometry}] = await app.page.evaluate(() => draw.toGeoJSON().features);
			expect(geometry).toEqual({type: 'Point', coordinates: [29.3, 41.2]});
			expect(await app.page.evaluate(() => map.getBounds().contains([41.2, 29.3]))).toBe(true);
		});

		test('on another copy of the world, a position is on that one', async ({app}) => {
			await app.page.evaluate(() => { map.setView([41, 389], 13, {animate: false}); });
			await app.button('Marker').click();
			await type(app, '41, 29.01');
			await app.press('Enter');
			expect(await app.page.evaluate(() => (draw.selected[0] as any).getLatLng().lng)).toBeCloseTo(389.01, 9);
			expect(await app.bar()).toEqual(['Position 41.00000, 29.01000']);
		});

		test('an arc takes its angle or its end, whatever came last', async ({app}) => {
			await app.button('Arc').click();
			await app.click([400, 300]);
			await app.page.mouse.move(500, 300);
			await type(app, '1000', '45');
			await app.press('Enter');
			await type(app, '120');
			expect(await app.bar()).toEqual(['Angle 120', 'Direction 165.0°']); // the other one follows
			await type(app, '', '90');
			expect(await app.bar()).toEqual(['Angle 45.0°', 'Direction 90']);
			await app.press('Enter');
			expect(await app.saved()).toEqual([{type: 'arc', radiusX: 1000, radiusY: 1000, rotation: 0, start: 45, end: 90}]);
		});

		test('a sector and a corridor', async ({app}) => {
			await app.button('Sector').click();
			await app.click([400, 300]);
			await type(app, '500', '300');
			await app.press('Enter');
			await type(app, '1,500', '120');
			await app.press('Enter');
			expect(await app.saved()).toEqual([{type: 'sector', innerRadius: 500, outerRadius: 1500, start: 300, end: 60}]);

			await app.draw('Line'); // leaves the sector alone
			await app.button('Corridor').click();
			await app.click([200, 500], [600, 500]);
			await app.press('Enter');
			await type(app, '0.25 nm');
			await app.press('Enter');
			expect((await app.saved())[1]).toEqual({type: 'corridor', width: 463});
		});

		test('the outer radius of a sector stays larger than the inner one', async ({app}) => {
			await app.button('Sector').click();
			await app.click([400, 300], [450, 300]);
			await app.page.mouse.move(400, 400);
			await type(app, '500');
			await expect(field(app, 'Outer radius')).toHaveAttribute('aria-invalid', 'true');
			await app.page.keyboard.type('0');
			await expect(field(app, 'Outer radius')).toHaveAttribute('aria-invalid', 'false');
			await app.press('Enter');
			expect(await app.saved()).toMatchObject([{innerRadius: expect.closeTo(50 * PIXEL, 0), outerRadius: 5000}]);

			// an app can say how large it is, and then the inner radius can only be smaller
			await app.page.evaluate(() => { draw.clear().start('sector', {outerRadius: 1000}); });
			await app.click([400, 300]);
			await type(app, '1200');
			await expect(field(app, 'Inner radius')).toHaveAttribute('aria-invalid', 'true');
			await app.press('Escape');
			await app.click([500, 300], [400, 400]);
			const [{innerRadius, outerRadius}] = await app.saved();
			expect([innerRadius, outerRadius]).toEqual([expect.closeTo(1000 - PIXEL, 0), 1000]);
		});

		test('an ellipse that is turned first', async ({app}) => {
			await app.button('Ellipse').click();
			await app.click([400, 300]);
			await app.page.mouse.move(450, 350);
			await app.button('Type numbers').click();
			await field(app, 'Rotation').click();
			await app.page.keyboard.type('45');
			await app.page.mouse.move(450, 350); // that's straight to the right of an ellipse that's turned like this
			expect((await app.label())[0]).toMatch(/^Radius 1.02 km/);
			await app.press('Escape', 'Escape');
		});

		test('the numbers of a selected shape can be changed', async ({app}) => {
			await app.load(rectangle);
			await app.click([300, 300]);
			await field(app, 'Width').click();
			await expect(field(app, 'Width')).toHaveValue(/^2881\.\d+ m$/);
			await type(app, '1 km');
			await expect(field(app, 'Width')).toHaveValue('1 km');
			expect((await app.size()).width).toBeCloseTo(1000, 5);
			expect(await app.events()).toBe('select');
			await app.press('Tab');
			expect(await app.events()).toBe('select update');
			await type(app, '500', '30');
			await app.press('Enter');
			expect(await app.events()).toBe('select update update update');
			expect(await app.bar()).toEqual(['Width 1.00 km', 'Height 500 m', 'Rotation 30.0°', 'Perimeter 3.00 km', 'Area 50.0 ha']);
			const [corners] = await app.shapes() as [number, number][][], middle = [0, 1].map(i => corners.reduce((sum, c) => sum + c[i], 0) / 4);
			expect([Math.round(middle[0]), Math.round(middle[1])]).toEqual([300, 300]);
			await app.press('Control+z', 'Control+z', 'Control+z');
			expect(await app.shapes()).toEqual([[[200, 400], [200, 200], [400, 200], [400, 400]]]);
		});

		test('Escape in a field gives the old number back, and leaving it without a change does nothing', async ({app}) => {
			await app.load({type: 'Point', points: [400, 300], shape: {type: 'circle', radius: 1440.6}});
			await app.click([400, 300]);
			await field(app, 'Radius').click();
			await type(app, '5');
			expect((await app.saved())[0].radius).toBe(5);
			await app.press('Escape');
			expect([(await app.saved())[0].radius, await focused(app), await app.selected()]).toEqual([1440.6, 'map', 1]);
			await field(app, 'Radius').click();
			await app.press('Tab');
			await field(app, 'Radius').fill('nothing');
			await expect(field(app, 'Radius')).toHaveAttribute('aria-invalid', 'true');
			await app.press('Tab');
			await expect(field(app, 'Radius')).toHaveValue('1.44 km');
			expect([(await app.saved())[0].radius, await app.events()]).toEqual([1440.6, 'select']);
		});

		test('typing on the map goes to the first number of the selected shape', async ({app}) => {
			await app.load({type: 'Point', points: [400, 300], shape: {type: 'circle', radius: 1440.6}});
			await app.click([400, 300]);
			await type(app, '720');
			await app.press('Enter');
			expect(await app.bar()).toEqual(['Radius 720 m', 'Perimeter 4.52 km', 'Area 1.63 km²']);
			await app.page.locator('#outside').focus();
			await app.press('5'); // it could be for the app
			expect(await app.bar()).toContain('Radius 720 m');
			await app.page.locator('#text').focus();
			await type(app, '12');
			await expect(app.page.locator('#text')).toHaveValue('12');
		});

		test('a marked corner has a position', async ({app}) => {
			await app.load(square);
			await app.click([300, 300], [400, 200]);
			await field(app, 'Position').click();
			await type(app, '41.02, 29.01');
			await app.press('Enter');
			const [{geometry}] = await app.page.evaluate(() => draw.toGeoJSON().features);
			expect((geometry as any).coordinates[0][1]).toEqual([29.01, 41.02]);
			expect(await app.events()).toBe('select update');
			await app.press('Control+z', 'Escape');
			await expect(field(app, 'Position')).toHaveCount(0);
		});

		test('typing counts after a press that ended where the browser could not see it', async ({app}) => {
			await app.load({type: 'Point', points: [400, 300], shape: {type: 'circleMarker'}});
			await app.click([400, 300]);
			await app.page.evaluate(() => {
				for (const [type, buttons] of [['pointerdown', 1], ['pointermove', 0]] as const) {
					map.getContainer().dispatchEvent(new PointerEvent(type, {
						clientX: 400, clientY: 300, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true, buttons
					}));
				}
			});
			await field(app, 'Position').fill('41, 29.01');
			await app.press('Enter');
			expect(await app.events()).toBe('select update');
		});

		test('screen readers hear the final values', async ({app}) => {
			const status = () => app.page.locator('.ldk-status').textContent();
			await app.load(rectangle);
			await app.click([300, 300]);
			await field(app, 'Width').click();
			await type(app, '500');
			expect(await status()).toMatch(/^Width 2.88 km, Height 2.88 km/); // not on every key
			await app.press('Enter');
			expect(await status()).toMatch(/^Width 500 m, Height 2.88 km/);
			await field(app, 'Height').click();
			await type(app, '7 bananas');
			await app.press('Escape');
			expect(await status()).toMatch(/^Width 500 m, Height 2.88 km/);
		});

		test('a rule about crossings counts for typed positions too', async ({app}) => {
			await app.restart({shapeOptions: {polygon: {allowSelfIntersection: false} as object}});
			await app.load(square);
			await app.click([300, 300], [400, 200]);
			const to = await app.page.evaluate(() => { const {lat, lng} = map.containerPointToLatLng([300, 500]); return `${lat}, ${lng}`; });
			await field(app, 'Position').fill(to);
			await expect(field(app, 'Position')).toHaveAttribute('aria-invalid', 'true');
			await app.press('Escape');
			expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [400, 400], [200, 400]]]);
		});

		test('other units, and other ways to write numbers', async ({app}) => {
			await app.page.evaluate(() => { document.documentElement.lang = 'de'; });
			await app.restart({units: 'imperial'});
			await app.load({type: 'Point', points: [400, 300], shape: {type: 'circle', radius: 304.8}});
			await app.click([400, 300]);
			await field(app, 'Radius').click();
			await expect(field(app, 'Radius')).toHaveValue('1000 ft');
			await type(app, '1.250,5');
			await app.press('Enter');
			expect((await app.saved())[0].radius).toBeCloseTo(1250.5 * 0.3048, 6);
			await field(app, 'Radius').click();
			await expect(field(app, 'Radius')).toHaveValue('1250,5 ft');
		});

		test('on a flat map, numbers have no unit', async ({app}) => {
			await app.flatten();
			await app.button('Rectangle').click();
			await type(app, '100, 200');
			await app.press('Enter');
			await type(app, '300', '50', '90');
			await app.press('Enter');
			expect(await app.size()).toMatchObject({width: expect.closeTo(300, 9), height: expect.closeTo(50, 9), rotation: 90});
			expect(await app.bar()).toContain('Rotation 90.0°');
		});

		test('an app decides which numbers show, and then others can not be typed', async ({app}) => {
			await app.restart({measurements: ['width', 'area']});
			await app.load(rectangle);
			await app.click([300, 300]);
			expect(await app.bar()).toEqual(['Width 2.88 km', 'Area 8.30 km²']);
			await app.restart({measurements: false});
			await app.load(rectangle);
			await app.click([300, 300]);
			await app.press('5');
			expect(await app.bar()).toEqual([]);
			await app.button('Rectangle').click(); // while drawing, people ask for them
			await app.click([500, 300]);
			await type(app, '500', '200');
			await app.press('Enter');
			expect((await app.shapes()).length).toBe(2);
		});

		test('without the toolbar, digits do nothing', async ({app}) => {
			await app.page.evaluate(() => {
				buttons.remove();
				draw.start('circle');
			});
			await app.click([400, 300]);
			await app.press('5');
			await app.click([500, 300]);
			expect((await app.shapes()).length).toBe(1);
		});

		test.describe('with a finger', () => {
			test.use({touch: true});

			test('a press on a button counts, although the numbers get longer then', async ({app}) => {
				await app.page.setViewportSize({width: 390, height: 700});
				await app.button('Rectangle').tap();
				await app.tap([200, 200]);
				await app.button('Type numbers').tap();
				await field(app, 'Width').fill('500'); // and then it's "500 m", which moves OK to the next line
				await app.button('OK').tap();
				expect((await app.size()).width).toBeCloseTo(500, 5);
				expect(await focused(app)).toBe('map');

				await app.button('Line').tap();
				await app.tap([200, 100], [300, 100]);
				await app.button('Type numbers').tap();
				await field(app, 'Segment').fill('500');
				await app.button('Undo').last().tap(); // the one in the bar
				await expect(app.page.locator('.ldk-message')).toHaveText('Place the next point');
				await expect(field(app, 'Segment')).toHaveValue('');
			});

			test('a button opens the numbers, and OK uses them', async ({app}) => {
				await app.button('Rectangle').tap();
				await app.tap([300, 300]);
				await app.button('Type numbers').tap();
				expect([await app.bar(), await focused(app)]).toEqual([['Width ', 'Height ', 'Rotation ', 'Position 40.99998, 28.98279'], 'Width']);
				await expect(app.button('OK')).toHaveAttribute('aria-disabled', 'true');
				await field(app, 'Width').fill('500');
				expect((await app.bar())[1]).toBe('Height 1.01 km'); // until there's a height, it has one that's easy to see
				await field(app, 'Height').fill('200');
				await app.button('OK').tap();
				expect(await app.size()).toMatchObject({width: expect.closeTo(500, 5), height: expect.closeTo(200, 5)});
				const [corners] = await app.shapes();
				expect(corners[1]).toEqual([300, 300]); // to the right and down

				await app.button('Line').tap();
				await app.tap([300, 100], [400, 100]);
				expect(await app.bar()).toEqual(['Segment 1.44 km', 'Direction 90.0°', expect.stringMatching(/^Position/)]);
				await app.button('Type numbers').tap();
				await field(app, 'Segment').fill('720.3');
				await app.button('OK').tap(); // straight on
				await app.button('Finish').tap();
				expect((await app.shapes())[1]).toEqual([[300, 100], [400, 100], [450, 100]]);
			});
		});
	});
}
