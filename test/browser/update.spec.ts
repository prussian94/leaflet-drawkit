import {everywhere, expect, PIXEL, test, type App} from './app.ts';

// Changes that an app makes with `draw.update`.

const rectangle = {type: 'Polygon', points: [[[200, 400], [200, 200], [400, 200], [400, 400], [200, 400]]], shape: {type: 'rectangle'}};
const triangle = {type: 'Polygon', points: [[[200, 200], [400, 200], [300, 400], [200, 200]]]};

/** Changes the first shape. The change can have points in pixels. Returns the message if that isn't possible. */
const update = (app: App, change: {[name: string]: unknown}) => app.page.evaluate(({points, ...change}: any) => {
	const place = (p: any): any => typeof p[0] === 'number' ? map.containerPointToLatLng(p) : p.map(place);
	try {
		draw.update(draw.shapes.getLayers()[0], points ? {...change, points: place(points)} : change);
		return '';
	} catch (error) {
		return (error as Error).message;
	}
}, change);

everywhere(() => {
	test('a rectangle gets another size around its center, and that can be undone', async ({app}) => {
		await app.load(rectangle);
		await update(app, {width: 100 * PIXEL, height: 50 * PIXEL});
		expect(await app.shapes()).toEqual([[[250, 325], [250, 275], [350, 275], [350, 325]]]);
		await update(app, {rotation: 90});
		expect(await app.shapes()).toEqual([[[275, 250], [325, 250], [325, 350], [275, 350]]]);
		expect(await app.size()).toMatchObject({
			width: expect.closeTo(100 * PIXEL, 5), height: expect.closeTo(50 * PIXEL, 5), rotation: expect.closeTo(90, 5)
		});
		expect(await app.events()).toBe('update update');
		await app.press('Control+z', 'Control+z');
		expect(await app.shapes()).toEqual([[[200, 400], [200, 200], [400, 200], [400, 400]]]);
		await app.press('Control+y');
		expect((await app.size()).width).toBeCloseTo(100 * PIXEL, 5);
	});

	test('all kinds of sizes, and the words of a text', async ({app}) => {
		const point = (shape: {type: string; [size: string]: unknown}) => ({type: 'Point', points: [400, 300], shape});
		for (const [shape, change] of [
			[point({type: 'circle', radius: 500}), {radius: 800}],
			[point({type: 'ellipse', radiusX: 500, radiusY: 300, rotation: 0}), {radiusY: 700, rotation: 20}],
			[point({type: 'sector', innerRadius: 0, outerRadius: 500, start: 0, end: 90}), {innerRadius: 600, outerRadius: 900, end: 180}],
			[point({type: 'text', text: 'Gate 5', rotation: 0}), {text: 'Gate 6', rotation: 45}],
			[{type: 'LineString', points: [[200, 300], [400, 300]], shape: {type: 'corridor', width: 500}}, {width: 200}]
		] as const) {
			await app.load(shape as Parameters<App['load']>[0]);
			expect(await update(app, change)).toBe('');
			expect(await app.saved()).toEqual([{...shape.shape, ...change}]);
			await app.press('Control+z');
			expect(await app.saved()).toEqual([shape.shape]);
		}
	});

	test('directions are saved from 0 to 360 degrees', async ({app}) => {
		await app.load({type: 'Point', points: [400, 300], shape: {type: 'sector', innerRadius: 0, outerRadius: 500, start: 0, end: 90}});
		await update(app, {start: -30, end: 400});
		expect(await app.saved()).toEqual([{type: 'sector', innerRadius: 0, outerRadius: 500, start: 330, end: 40}]);
		await app.press('Control+z');
		expect(await update(app, {innerRadius: 600})).toBe('This can\'t be the innerRadius: 600.'); // that's more than the outer one
		expect(await app.saved()).toEqual([{type: 'sector', innerRadius: 0, outerRadius: 500, start: 0, end: 90}]);
		await update(app, {start: 10, end: 370});
		expect((await app.size()).angle).toBe(360);
	});

	test('other points, in the structure that a shape has', async ({app}) => {
		const hole = [[250, 220], [350, 220], [300, 300]], ring = [[200, 200], [400, 200], [300, 500]];
		for (const [shape, points, result] of [
			[triangle, ring, ring], [triangle, [ring, hole], [...ring, null, ...hole]],
			[{type: 'LineString', points: [[100, 100], [200, 100]]}, ring, ring],
			[{type: 'Point', points: [400, 300]}, [100, 200], [[100, 200]]],
			[{type: 'Point', points: [400, 300], shape: {type: 'circle', radius: 500}}, [100, 200], [[100, 200]]],
			[{type: 'Point', points: [400, 300], shape: {type: 'text', text: 'A', rotation: 0}}, [[100, 200]], [[100, 200]]],
			[{type: 'MultiPoint', points: [[100, 100], [200, 100]]}, ring, ring],
			[rectangle, [[100, 300], [100, 100], [200, 100], [200, 300]], [[100, 300], [100, 100], [200, 100], [200, 300]]]
		] as const) {
			await app.load(shape as Parameters<App['load']>[0]);
			expect(await update(app, {points})).toBe('');
			expect(await app.shapes()).toEqual([result]);
			expect(await app.events()).toBe('update');
			await app.press('Control+z');
			expect(await app.shapes()).not.toEqual([result]);
		}
	});

	test('nothing happens if nothing changes', async ({app}) => {
		await app.load({type: 'Point', points: [400, 300], shape: {type: 'circle', radius: 500}});
		expect([await update(app, {radius: 500}), await update(app, {}), await update(app, {points: [400, 300]})]).toEqual(['', '', '']);
		expect([await app.events(), await app.page.evaluate(() => draw.canUndo)]).toEqual(['', false]);
	});

	test('what is not possible throws, and changes nothing', async ({app}) => {
		await app.load(rectangle);
		expect(await update(app, {radius: 5}))
			.toBe('"radius" isn\'t a size of this shape. Its type is rectangle, and it has: points, width, height, rotation.');
		expect(await update(app, {width: NaN})).toBe('This can\'t be the width: NaN.');
		expect(await update(app, {width: '500'})).toBe('This can\'t be the width: 500.');
		expect(await update(app, {width: 0})).toBe('This can\'t be the width: 0.');
		expect(await update(app, {points: [[200, 200], [400, 200], [300, 300]]})).toBe('These aren\'t the right number of points for this shape.');
		expect(await app.page.evaluate(() => {
			try { draw.update(new (window as any).L.Marker([41, 29]), {points: [41, 28]}); } catch (error) { return (error as Error).message; }
			return '';
		})).toBe('This isn\'t one of the drawn shapes.');
		expect([await app.shapes(), await app.events()]).toEqual([[[[200, 400], [200, 200], [400, 200], [400, 400]]], '']);
	});

	test('it works for the selected shape, during a drag and while drawing', async ({app}) => {
		await app.load(rectangle);
		await app.click([300, 300]);
		await update(app, {width: 100 * PIXEL});
		expect((await app.bar())[0]).toBe('Width 1.44 km');
		expect([await app.hasHandle([250, 200]), await app.hasHandle([200, 200])]).toEqual([true, false]);
		await app.page.mouse.move(300, 300);
		await app.page.mouse.down();
		await app.page.mouse.move(350, 300, {steps: 3});
		await update(app, {height: 100 * PIXEL}); // that ends the drag
		await app.page.mouse.move(400, 300);
		await app.page.mouse.up();
		expect(await app.shapes()).toEqual([[[250, 350], [250, 250], [350, 250], [350, 350]]]);

		await app.button('Line').click();
		await app.click([500, 100]);
		await update(app, {rotation: 45});
		await app.click([600, 100]);
		await app.press('Enter');
		expect((await app.shapes())[1]).toEqual([[500, 100], [600, 100]]);
	});
});

test('an app decides about the numbers of its own shapes', async ({app}) => {
	await app.page.evaluate(() => {
		const {defineShape, Draw, DrawToolbar} = Drawkit;
		defineShape({
			type: 'star',
			sizes: {radius: 1000, tips: 5, secret: 1},
			outline: ({points: [center], radius, tips}, ground) => Array.from({length: 2 * tips}, (_, i) =>
				ground.destination(center, i % 2 ? radius / 2 : radius, i * 180 / tips)),
			fields: ['radius', {
				name: 'Tips', get: ({tips}) => tips, set: (_, tips) => Number.isInteger(tips) && tips > 1 && tips < 100 ? {tips} : undefined
			}, {
				name: 'Diameter', unit: 'length', group: 'radius', get: ({radius}) => 2 * radius, set: (_, value) => ({radius: value / 2})
			}]
		});
		buttons.remove();
		draw.destroy();
		const again = new Draw(map);
		Object.assign(window, {draw: again, buttons: new DrawToolbar(again).addTo(map)});
	});
	await app.load({type: 'Point', points: [400, 300], shape: {type: 'star', radius: 1000, tips: 5, secret: 1}});
	await app.click([400, 300]);
	const bar = await app.bar();
	expect([bar[0], bar[bar.length - 1]]).toEqual(['Radius 1.00 km · 2.00 km', 'Tips 5']);
	const field = (name: string) => app.page.getByRole('textbox', {name});
	await field('Tips').fill('2.5');
	await expect(field('Tips')).toHaveAttribute('aria-invalid', 'true');
	await field('Tips').fill('8');
	await app.press('Enter');
	await field('Diameter').fill('3 km');
	await app.press('Enter');
	expect(await app.saved()).toEqual([{type: 'star', radius: 1500, tips: 8, secret: 1}]);
});
