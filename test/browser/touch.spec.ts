import {everywhere, expect, test, type XY} from './app.ts';

const square = {type: 'Polygon', points: [[[300, 200], [500, 200], [500, 400], [300, 400], [300, 200]]]};
const line = {type: 'LineString', points: [[200, 200], [400, 300], [600, 200]]};

test.use({touch: true});

everywhere(() => {
	test('draws a polygon with taps and the Finish button', async ({app}) => {
		await app.button('Polygon').tap();
		await app.tap([200, 200], [400, 200], [300, 400]);
		await app.button('Finish').tap();
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [300, 400]]]);
		expect(await app.events()).toBe('tool tool create select');
	});

	test('a tap near the first point closes a polygon', async ({app}) => {
		await app.button('Polygon').tap();
		await app.tap([200, 200], [400, 200], [300, 400], [212, 210]);
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [300, 400]]]);
	});

	test('a double tap finishes a line and does not zoom', async ({app}) => {
		const zoom = await app.page.evaluate(() => map.getZoom());
		await app.button('Line').tap();
		await app.tap([200, 200], [400, 200], [404, 203]);
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200]]]);
		expect(await app.page.evaluate(() => map.getZoom())).toBe(zoom);
	});

	test('draws a rectangle with a swipe or two taps', async ({app}) => {
		await app.page.evaluate(() => {
			const rows = (name: string) => [...document.querySelectorAll(`${name}:not([hidden]) .ldk-row`)].map(row => row.textContent);
			draw.on('measure', () => { Object.assign(window, {last: [rows('.ldk-label'), rows('.ldk-bar')]}); });
		});
		await app.button('Rectangle').tap();
		await app.swipe([200, 200], [300, 250], [400, 300]);
		expect(await app.shapes()).toEqual([[[200, 300], [200, 200], [400, 200], [400, 300]]]);
		// the numbers were next to the finger, and in the bar in case the hand covers them
		const sizes = ['Width 2.88 km', 'Height 1.44 km', 'Perimeter 8.64 km', 'Area 4.15 km²'];
		expect(await app.page.evaluate('last')).toEqual([[...sizes, 'Position 40.99998, 28.99996'], sizes]);

		await app.button('Rectangle').tap();
		await app.tap([500, 200], [600, 350]);
		expect((await app.shapes())[1]).toEqual([[500, 350], [500, 200], [600, 200], [600, 350]]);
		expect(await app.events()).toBe('tool tool create select select tool tool create select');
	});

	test('a finger can turn a rectangle', async ({app}) => {
		await app.load({type: 'Polygon', points: [[[300, 350], [300, 250], [500, 250], [500, 350], [300, 350]]], shape: {type: 'rectangle'}});
		await app.tap([420, 320]);
		await app.swipe([400, 214], [480, 260], [520, 300]); // the handle is further away than it is for a mouse
		expect(await app.shapes()).toEqual([[[350, 200], [450, 200], [450, 400], [350, 400]]]);
	});

	test('a dot has to be selected before a finger can move it', async ({app}) => {
		await app.load({type: 'Point', points: [300, 300], shape: {type: 'circleMarker'}});
		await app.swipe([300, 300], [350, 300], [400, 300]);
		expect(await app.events()).toBe('');
		const [[start]] = await app.shapes(); // the map may have moved
		await app.tap([start![0] + 15, start![1]]);
		await app.swipe(start!, [start![0], start![1] + 50], [start![0], start![1] + 100]);
		expect(await app.shapes()).toEqual([[[start![0], start![1] + 100]]]);
		expect(await app.events()).toBe('select update');
	});

	test('the buttons at the bottom take back a point and cancel', async ({app}) => {
		await app.button('Line').tap();
		await app.tap([200, 200], [400, 200], [300, 400]);
		await app.page.locator('.ldk-bar').getByRole('button', {name: 'Undo'}).tap();
		await app.button('Finish').tap();
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200]]]);
		await app.button('Line').tap();
		await app.tap([300, 300]);
		await app.button('Cancel').tap();
		expect(await app.shapes()).toHaveLength(1);
		expect(await app.page.evaluate(() => draw.tool)).toBeNull();
	});

	test('quick taps on buttons do not zoom the map', async ({app}) => {
		const zoom = await app.page.evaluate(() => map.getZoom());
		await app.button('Line').tap();
		await app.button('Polygon').tap();
		await app.button('Marker').tap();
		await app.button('Select').tap();
		expect(await app.page.evaluate(() => map.getZoom())).toBe(zoom);
	});

	test('a tap next to a thin line selects it', async ({app}) => {
		await app.load(line);
		await app.tap([300, 262]);
		expect(await app.selected()).toBe(1);
		await app.tap([300, 500]);
		expect(await app.selected()).toBe(0);
	});

	test('drags a corner without having to hit it exactly', async ({app}) => {
		await app.load(square);
		await app.tap([400, 300]);
		await app.swipe([512, 188], [562, 158], [612, 138]);
		expect(await app.shapes()).toEqual([[[300, 200], [600, 150], [500, 400], [300, 400]]]);
		expect(await app.events()).toBe('select update');
	});

	test('drags the whole shape', async ({app}) => {
		await app.load(square);
		await app.tap([420, 320]);
		await app.swipe([400, 320], [450, 330], [500, 340]);
		expect(await app.shapes()).toEqual([[[400, 220], [600, 220], [600, 420], [400, 420]]]);
	});

	test('a marker has to be selected before a finger can move it', async ({app}) => {
		await app.load({type: 'Point', points: [300, 300]});
		await app.swipe([300, 285], [350, 285], [400, 285]);
		expect(await app.events()).toBe('');
		const [[start]] = await app.shapes(); // the map may have moved
		await app.tap([start![0], start![1] - 15]);
		expect(await app.selected()).toBe(1);
		await app.swipe([start![0], start![1] - 15], [start![0], start![1] + 35], [start![0], start![1] + 85]);
		expect(await app.shapes()).toEqual([[[start![0], start![1] + 100]]]);
		expect(await app.events()).toBe('select update');
	});

	test('a tap on a corner marks it for the delete button', async ({app}) => {
		await app.load(square);
		await app.tap([400, 300], [500, 200]);
		await app.button('Delete point').tap();
		expect(await app.shapes()).toEqual([[[300, 200], [500, 400], [300, 400]]]);
	});

	test('a tap on the middle of an edge adds a corner there', async ({app}) => {
		await app.load(square);
		await app.tap([420, 320], [400, 200]);
		expect(await app.shapes()).toEqual([[[300, 200], [400, 200], [500, 200], [500, 400], [300, 400]]]);
		await app.button('Undo').tap();
		expect(await app.shapes()).toEqual([square.points[0].slice(0, -1)]);
	});

	test('the page does not scroll while drawing or editing', async ({app}) => {
		const action = () => app.page.evaluate(() => map.getContainer().style.touchAction);
		expect(await action()).toBe('');
		await app.button('Line').tap();
		expect(await action()).toBe('none');
		await app.button('Cancel').tap();
		expect(await action()).toBe('');
		await app.load(square);
		await app.tap([400, 300]);
		expect(await action()).toBe('none');
		await app.tap([600, 500]);
		expect(await action()).toBe('');
	});

	test.describe('with real fingers', () => {
		test.skip(({browserName}) => browserName !== 'chromium', 'only Chromium can do this in a test');

		test('a finger pans the map while drawing and adds no point', async ({app}) => {
			await app.button('Line').tap();
			await app.tap([200, 200]);
			await app.swipe([400, 300], [500, 350]);
			await app.tap([600, 400]);
			await app.button('Finish').tap();
			expect(await app.shapes()).toEqual([[[300, 250], [600, 400]]]);
		});

		test('two fingers zoom while drawing and add no point', async ({app}) => {
			await app.button('Line').tap();
			await app.tap([200, 200], [600, 200]);
			const zoom = await app.page.evaluate(() => map.getZoom());
			await app.fingers([200, 160, 120, 80].map(d => [[400 - d, 300], [400 + d, 300]]));
			await expect.poll(() => app.page.evaluate(() => map.getZoom())).toBeLessThan(zoom);
			await app.button('Finish').tap();
			expect((await app.shapes())[0]).toHaveLength(2);
		});

		test('two fingers zoom while drawing a rectangle, and leave nothing behind', async ({app}) => {
			await app.button('Rectangle').tap();
			const zoom = await app.page.evaluate(() => map.getZoom());
			await app.fingers([[[380, 300]], ...[180, 140, 100, 60].map((d): XY[] => [[400 - d, 300], [400 + d, 300]])]);
			await expect.poll(() => app.page.evaluate(() => map.getZoom())).toBeLessThan(zoom);
			expect(await app.shapes()).toEqual([]);
			await app.tap([200, 200], [400, 300]);
			expect(await app.shapes()).toEqual([[[200, 300], [200, 200], [400, 200], [400, 300]]]);
		});

		test('a second finger does not disturb a drag', async ({app}) => {
			await app.load(square);
			await app.tap([400, 300]);
			await app.fingers([[[500, 200]], [[520, 190]], [[540, 180], [300, 500]], [[560, 170], [200, 520]], [[600, 150], [100, 540]]]);
			expect(await app.shapes()).toEqual([[[300, 200], [600, 150], [500, 400], [300, 400]]]);
		});

		test('resting on a corner and then dragging works', async ({app}) => {
			await app.load(square);
			await app.tap([400, 300]);
			const client = await app.page.context().newCDPSession(app.page);
			const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...at: number[]) =>
				client.send('Input.dispatchTouchEvent', {type, touchPoints: at.length ? [{x: at[0], y: at[1]}] : []});
			await touch('touchStart', 500, 200);
			await app.page.waitForTimeout(900); // long enough for a context menu
			for (const [x, y] of [[520, 190], [560, 170], [600, 150]]) { await touch('touchMove', x, y); }
			await touch('touchEnd');
			expect(await app.shapes()).toEqual([[[300, 200], [600, 150], [500, 400], [300, 400]]]);
		});

		test('buttons are large enough for a finger', async ({app}) => {
			const box = await app.button('Line').boundingBox();
			expect(box?.width).toBeGreaterThanOrEqual(44);
			expect(box?.height).toBeGreaterThanOrEqual(44);
		});
	});
});
