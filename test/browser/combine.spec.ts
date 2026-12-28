import {everywhere, expect, PIXEL, test, type App, type XY} from './app.ts';

// Cutting, splitting and merging. The math has its own tests, and these are about the tools and what happens to the shapes.

const box = (x: number, y: number, width: number, height = width): XY[] =>
	[[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
const polygon = (...rings: XY[][]) => ({type: 'Polygon', points: rings.map(ring => [...ring, ring[0]])});
const line = (...points: XY[]) => ({type: 'LineString', points});
const circle = (x: number, y: number, pixels: number) => ({type: 'Point', points: [x, y], shape: {type: 'circle', radius: pixels * PIXEL}});

/** Everything that's saved, to compare it with what's there after undoing. */
const saved = ({page}: App) => page.evaluate(() => JSON.stringify(draw.toGeoJSON()));
/** The area of each shape in pixels. */
const areas = ({page}: App) => page.evaluate(pixel => draw.shapes.getLayers()
	.map(layer => Math.round(draw.measure(layer).area! / pixel ** 2 / 100) * 100), PIXEL);
const names = ({page}: App) => page.evaluate(() => draw.toGeoJSON().features.map(({properties}) => properties.name));
const message = ({page}: App) => page.locator('.ldk-message').textContent();

everywhere(() => {
	test('cuts a hole, and undo brings back the exact original', async ({app}) => {
		await app.load(polygon(box(200, 150, 300)));
		const before = await saved(app);
		await app.draw('Cut out', ...box(300, 250, 100));
		const [shape] = await app.shapes(), sorted = (points: unknown[]) => points.map(String).sort();
		expect(shape.indexOf(null)).toBe(4);
		expect([shape.slice(0, 4), shape.slice(5)].map(sorted)).toEqual([box(200, 150, 300), box(300, 250, 100)].map(sorted));
		expect(await areas(app)).toEqual([80000]);
		expect([await app.events(), await app.selected()]).toEqual(['tool tool update select', 1]);

		const after = await saved(app);
		await app.press('Control+z');
		expect(await saved(app)).toBe(before);
		await app.press('Control+y');
		expect(await saved(app)).toBe(after);
		expect(await app.drafts()).toBe(0);
	});

	test('a circle becomes a polygon, and comes back', async ({app}) => {
		await app.load(circle(400, 300, 100));
		const before = await saved(app);
		await app.draw('Cut out', ...box(400, 150, 200, 300));
		expect(await app.saved()).toEqual([undefined]);
		expect(await names(app)).toEqual(['Shape 1']);
		const [area] = await areas(app);
		expect(Math.abs(area - Math.PI * 5000)).toBeLessThan(150);
		expect(await app.events()).toBe('tool tool remove create select');
		await app.press('Control+z');
		expect(await saved(app)).toBe(before);
		expect(await app.selected()).toBe(1);
	});

	test('splits a shape into two', async ({app}) => {
		await app.load(polygon(box(200, 150, 300, 200)));
		await app.draw('Split', [400, 100], [400, 500]);
		expect(await areas(app)).toEqual([40000, 20000]);
		expect(await names(app)).toEqual(['Shape 1', 'Shape 1']);
		expect(await app.page.evaluate(() => new Set(draw.toGeoJSON().features.map(f => f.id)).size)).toBe(2);
		expect(await app.events()).toBe('tool tool update create select');
	});

	test('merges shapes one after the other', async ({app}) => {
		await app.load(polygon(box(200, 150, 100)), polygon(box(300, 150, 100)), polygon(box(350, 200, 100)), polygon(box(600, 400, 50)));
		const before = await saved(app);
		await app.button('Merge').click();
		expect(await message(app)).toBe('Choose the first shape');
		await app.click([250, 200]);
		expect(await message(app)).toBe('Choose a shape to add, or finish');
		await app.click([330, 180], [420, 280]);
		expect(await areas(app)).toEqual([27500, 2500]);
		await app.click([625, 425]);
		expect(await areas(app)).toEqual([30000]);
		expect((await app.shapes())[0].filter(p => !p)).toHaveLength(1); // a second part

		// each one is a step of its own, and undoing them stays in the tool
		await app.press('Control+z', 'Control+z');
		expect(await areas(app)).toEqual([20000, 10000, 2500]);
		await app.click([420, 280]);
		expect(await areas(app)).toEqual([27500, 2500]);
		await app.press('Enter');
		expect(await app.selected()).toBe(1);
		await app.press('Control+z', 'Control+z');
		expect(await saved(app)).toBe(before);
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a cut that goes through a shape leaves several, which look the same', async ({app}) => {
			await app.load({type: 'LineString', points: [[200, 300], [600, 300]], shape: {type: 'corridor', width: 60 * PIXEL}});
			await app.page.evaluate(() => { (draw.shapes.getLayers()[0] as any).setStyle({color: '#ff0000', weight: 5}); });
			await app.draw('Cut out', ...box(300, 200, 50, 200));
			expect(await areas(app)).toEqual([15000, 6000]);
			expect(await app.page.evaluate(() => draw.shapes.getLayers().map(({options}: any) => [options.color, options.weight, options.fillRule])))
				.toEqual([['#ff0000', 5, 'evenodd'], ['#ff0000', 5, 'evenodd']]);
			await app.press('Control+z');
			expect(await app.saved()).toEqual([{type: 'corridor', width: expect.closeTo(60 * PIXEL, 3)}]);
		});

		test('everything below is cut, or only the selected shape', async ({app}) => {
			await app.load(polygon(box(200, 200, 100)), polygon(box(300, 200, 100)), line([200, 350], [400, 350]));
			await app.draw('Cut out', ...box(250, 150, 100, 300));
			expect(await app.shapes()).toHaveLength(4);
			expect(await areas(app).then(all => all.slice(0, 2))).toEqual([5000, 5000]);
			expect(await app.selected()).toBe(0);
			await app.press('Control+z');

			await app.click([220, 220]);
			await app.draw('Cut out', ...box(250, 150, 100, 300));
			expect(await app.shapes()).toHaveLength(3);
			expect(await areas(app).then(all => all.slice(0, 2))).toEqual([5000, 10000]);
			expect(await app.selected()).toBe(1);

			// unless the cut doesn't touch it
			await app.draw('Cut out', ...box(350, 150, 100, 100));
			expect(await areas(app).then(all => all.slice(0, 2))).toEqual([5000, 7500]);
		});

		test('a cut that hits nothing says so, and can go on', async ({app}) => {
			await app.load(polygon(box(200, 200, 100)));
			await app.draw('Cut out', [400, 200], [500, 200], [500, 300]);
			expect(await app.bar()).toEqual(['There\'s no shape to cut here']);
			await app.click([250, 300]);
			await app.press('Enter');
			expect(await app.events()).toBe('tool tool update select');

			await app.draw('Split', [100, 250], [250, 250]);
			expect(await app.bar()).toEqual(['The line has to go all the way through a shape']);
			await app.click([350, 250]);
			await app.press('Enter');
			expect(await app.shapes()).toHaveLength(2);
		});

		test('leaving the tool cuts nothing', async ({app}) => {
			await app.load(polygon(box(200, 200, 100)));
			const before = await saved(app);
			await app.button('Cut out').click();
			await app.click(...box(250, 250, 200));
			await app.button('Line').click();
			await app.button('Split').click();
			await app.click([250, 100], [250, 500]);
			await app.press('Escape');
			expect(await saved(app)).toBe(before);
			expect(await app.events()).toBe('tool tool tool tool tool tool');
			expect(await app.drafts()).toBe(0);
		});

		test('lines, arcs and arrows can be cut', async ({app}) => {
			await app.load(
				line([100, 200], [500, 200]),
				{...line([100, 300], [500, 300]), shape: {type: 'arrow', width: 0}},
				{type: 'Point', points: [300, 500], shape: {type: 'arc', radiusX: 100 * PIXEL, radiusY: 100 * PIXEL, rotation: 0, start: 270, end: 90}}
			);
			await app.draw('Cut out', ...box(250, 150, 50, 300));
			const kinds = await app.page.evaluate(() => draw.toGeoJSON().features.map(f => [f.geometry.type, f.properties.shape?.type, f.properties.name]));
			expect(kinds).toEqual([
				['LineString', undefined, 'Shape 1'], ['LineString', undefined, 'Shape 1'],
				['LineString', 'arrow', 'Shape 2'], ['LineString', undefined, 'Shape 2'],
				['LineString', undefined, 'Shape 3'], ['LineString', undefined, 'Shape 3']
			]);
			const shapes = await app.shapes();
			expect(shapes.slice(0, 4)).toEqual([
				[[300, 200], [500, 200]], [[100, 200], [250, 200]], [[300, 300], [500, 300]], [[100, 300], [250, 300]]]);
		});

		test('an arrow without its tip is only a line', async ({app}) => {
			await app.load({...line([100, 300], [500, 300]), shape: {type: 'arrow', width: 0}});
			await app.draw('Cut out', ...box(400, 200, 200));
			expect(await app.shapes()).toEqual([[[100, 300], [400, 300]]]);
			expect(await app.saved()).toEqual([undefined]);
		});

		test('a shape that is cut away completely is gone, and markers and texts stay', async ({app}) => {
			const point = (x: number, y: number, shape?: any) => ({type: 'Point', points: [x, y], shape});
			await app.load(
				polygon(box(200, 200, 100)), point(250, 250), point(260, 260, {type: 'circleMarker'}),
				point(230, 230, {type: 'text', text: 'Gate', rotation: 0}), {type: 'MultiPoint', points: [[210, 210], [290, 290]]}
			);
			await app.draw('Cut out', ...box(150, 150, 200));
			expect(await names(app)).toEqual(['Shape 2', 'Shape 3', 'Shape 4', 'Shape 5']);
			expect(await app.events()).toBe('tool tool remove');
			await app.press('Control+z');
			expect(await app.shapes()).toHaveLength(5);
		});

		test('new pieces are where the old shape was, and not on top of others', async ({app}) => {
			await app.load(circle(400, 300, 200), polygon(box(420, 280, 40)));
			await app.draw('Split', [400, 50], [400, 520]);
			await app.press('Escape');
			await app.click([440, 300]);
			expect(await app.page.evaluate(() => draw.selected.map(layer => draw.toGeoJSON().features.length && (layer as any).feature.id))).toEqual([2]);
			expect(await names(app), 'saved from the lowest to the topmost one').toEqual(['Shape 1', 'Shape 1', 'Shape 2']);
			await app.press('Escape', 'Control+z');
			await app.press('Escape');
			await app.click([440, 300]);
			expect(await app.page.evaluate(() => draw.selected.map(layer => (layer as any).feature.id))).toEqual([2]);
		});

		test('merging starts with the selected shape, and areas and lines do not mix', async ({app}) => {
			await app.load(polygon(box(200, 200, 100)), circle(350, 250, 80), line([100, 400], [200, 400]), line([300, 400], [400, 400]));
			await app.click([220, 220]);
			await app.button('Merge').click();
			expect(await message(app)).toBe('Choose a shape to add, or finish');
			await app.click([150, 400]);
			expect(await app.bar()).toEqual(['Areas and lines can\'t be merged']);
			await app.click([380, 250]);
			expect(await app.saved()).toEqual([undefined, undefined, undefined]);
			await app.button('Finish').click();
			expect(await app.selected()).toBe(1);

			await app.click([700, 500]);
			await app.button('Merge').click();
			await app.click([150, 400], [350, 400]);
			expect((await app.shapes()).at(-1)).toEqual([[100, 400], [200, 400], [300, 400], [400, 400]]);
		});

		test('the buttons need something to work on', async ({app}) => {
			const state = async () => Promise.all(['Cut out', 'Split', 'Merge'].map(name => app.button(name).getAttribute('aria-disabled')));
			expect(await state()).toEqual(['true', 'true', 'true']);
			await app.draw('Marker', [100, 400]);
			expect(await state()).toEqual(['true', 'true', 'true']);
			await app.draw('Rectangle', [200, 200], [300, 300]);
			expect(await state()).toEqual(['false', 'false', 'true']);
			await app.draw('Line', [200, 400], [300, 400]);
			expect(await state()).toEqual(['false', 'false', 'false']);
			await app.page.evaluate(() => { draw.editable = false; });
			await expect(app.button('Cut out')).toBeHidden();
			expect(await app.page.evaluate(() => draw.start('cut').tool)).toBeNull();
		});

		test('with repeat, the tool stays', async ({app}) => {
			await app.restart({repeat: ['cut']});
			await app.load(polygon(box(200, 200, 200)));
			await app.draw('Cut out', ...box(220, 220, 20));
			await app.click(...box(300, 300, 20));
			await app.press('Enter');
			expect(await areas(app)).toEqual([39200]);
			expect(await app.page.evaluate(() => draw.tool)).toBe('cut');
		});

		test('how the tools look can be changed', async ({app}) => {
			await app.restart({shapeOptions: {cut: {color: '#00aa00'}}});
			await app.load(circle(300, 300, 100));
			await app.button('Cut out').click();
			await app.click([300, 300], [400, 300], [400, 400]);
			const path = app.page.locator('.leaflet-drawkit-pane path');
			await expect(path).toHaveAttribute('stroke', '#00aa00');
			await expect(path).toHaveAttribute('stroke-dasharray', '6 5');
		});

		test('a selected style does not stay on the pieces', async ({app}) => {
			await app.restart({selectedStyle: {color: '#ff00ff', dashArray: '1 9'}});
			await app.load(circle(300, 300, 100));
			await app.click([300, 300]);
			await app.page.evaluate(() => {
				const {lat, lng} = map.getCenter(), {L} = window as any;
				draw.split(new L.Polyline([map.containerPointToLatLng([300, 100]), map.containerPointToLatLng([300, 500])]));
				return [lat, lng];
			});
			expect(await app.page.evaluate(() => draw.shapes.getLayers().map(({options}: any) => [options.color, options.dashArray ?? null])))
				.toEqual([['#3388ff', null], ['#3388ff', null]]);
		});

		test('apps can do all of it', async ({app}) => {
			await app.load(polygon(box(200, 200, 100)), polygon(box(400, 200, 100)), line([100, 400], [600, 400]), {type: 'Point', points: [50, 50]});
			const result = await app.page.evaluate(() => {
				const {L} = window as any, at = (...points: [number, number][]) => points.map(p => map.containerPointToLatLng(p));
				const [a, b, line, marker] = draw.shapes.getLayers(), count = () => draw.shapes.getLayers().length;
				const cutter = new L.Polygon(at([250, 100], [450, 100], [450, 500], [250, 500])), through = new L.Polyline(at([225, 100], [225, 500]));
				const failure = (fn: () => void) => { try { fn(); return ''; } catch (error) { return (error as Error).message; } };
				const results = [
					draw.cut(cutter, [a]).length, count(),
					draw.split(through.toGeoJSON()).length, count(),
					draw.cut(new L.Polygon(at([700, 500], [710, 500], [710, 510]))).length,
					draw.merge([a, b]) === a, count(),
					failure(() => { draw.cut(through); }),
					failure(() => { draw.split(cutter); }),
					failure(() => { draw.merge([a, line]); }),
					failure(() => { draw.merge([a]); }),
					failure(() => { draw.merge([a, marker]); }),
					failure(() => { draw.cut(cutter, [through]); }),
					failure(() => { draw.cut({type: 'Feature', properties: {}, geometry: {type: 'GeometryCollection', geometries: []}}); })
				];
				while (draw.canUndo) { draw.undo(); }
				return [...results, count()];
			});
			const [only, line_, mix] = [
				'Only an area can be cut out of shapes, such as a polygon or a circle.', 'Only a line can split shapes.',
				'Only areas can be joined to areas, and lines to lines.'
			];
			expect(result).toEqual([
				1, 4, 4, 6, 0, true, 5, only, line_, mix, mix, mix, 'This isn\'t one of the drawn shapes.', 'This isn\'t a layer or valid GeoJSON.', 4
			]);
		});

		test('one drawn shape can cut another one', async ({app}) => {
			await app.load(polygon(box(200, 200, 100)), circle(300, 300, 50));
			await app.page.evaluate(() => { draw.cut(draw.shapes.getLayers()[1]); });
			expect(await app.saved()).toEqual([undefined, {type: 'circle', radius: expect.closeTo(50 * PIXEL, 3)}]);
			const [area] = await areas(app);
			expect(Math.abs(area - (10000 - Math.PI * 2500 / 4))).toBeLessThan(100);
		});

		test('on a flat map', async ({app}) => {
			await app.flatten();
			await app.draw('Circle', [300, 300], [400, 300]);
			await app.draw('Split', [200, 300], [500, 300]);
			const sizes = await app.page.evaluate(() => draw.shapes.getLayers().map(layer => draw.measure(layer).area!));
			for (const size of sizes) { expect(size).toBeCloseTo(Math.PI * 5000, -2); }
			expect(sizes).toHaveLength(2);
		});

		// the shapes are all over the map, and each step changes some of them
		test('areas add up after a hundred random cuts, and undo brings everything back', async ({app}) => {
			const wrong = await app.page.evaluate(() => {
				let seed = 4711;
				const {L} = window as any, next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
				const place = (x: number, y: number) => map.containerPointToLatLng([x, y]);
				const star = (x: number, y: number, r: number, count: number) => Array.from({length: count}, (_, i) => {
					const angle = 2 * Math.PI * i / count, length = r * (0.3 + 0.7 * next());
					return place(x + length * Math.cos(angle), y + length * Math.sin(angle));
				});
				const any = () => [800 * next(), 600 * next(), 30 + 120 * next()] as const;
				const shapes = [
					...Array.from({length: 12}, () => { const [x, y, r] = any(); return new L.Polygon(star(x, y, r, 12)); }),
					...Array.from({length: 4}, () => { const [x, y, r] = any(); return new L.Circle(place(x, y), {radius: 14 * r}); }),
					...Array.from({length: 4}, () => { const [x, y, r] = any(); return new Drawkit.Corridor(star(x, y, 2 * r, 4), {width: 10 * r}); }),
					...Array.from({length: 4}, () => { const [x, y, r] = any(); return new Drawkit.Sector([place(x, y)], {outerRadius: 14 * r, end: 200}); })
				];
				for (const shape of shapes) { draw.add(shape); }
				const sizeOf = (geometry: any) => draw.measure(new L.GeoJSON(geometry).getLayers()[0]).area!;
				const total = () => draw.toGeoJSON({outline: true}).features.reduce((sum, {geometry}) => sum + sizeOf(geometry), 0);
				const problems: string[] = [], states = [JSON.stringify(draw.toGeoJSON())];
				for (let i = 0; i < 100; i++) {
					const [x, y, r] = any(), before = total(), layers = draw.shapes.getLayers(), count = layers.length;
					if (i % 3 === 0) { // what's cut out, and what's left
						const one = layers[Math.floor(count * next())], middle = map.latLngToContainerPoint((one as any).getBounds().getCenter());
						const cutter = new L.Polygon(star(middle.x + 40 * next(), middle.y + 40 * next(), r / 3, 7));
						const own = sizeOf(draw.toGeoJSON({outline: true}).features.find(f => f.id === (one as any).feature.id)!.geometry);
						const rest = draw.cut(cutter, [one]).reduce((sum, layer) => sum + draw.measure(layer).area!, 0);
						if (rest && !(rest < own)) { problems.push(`${i}: ${own} was cut to ${rest}`); }
					} else {
						const line = new L.Polyline([place(x, y), place(800 * next(), 600 * next()), place(800 * next(), 600 * next())]);
						draw.split(line, layers.filter(() => next() < 5 / count));
						if (Math.abs(total() - before) > 1e-5 * before) { problems.push(`${i}: ${before} was split into ${total()}`); }
						if (draw.shapes.getLayers().length < count) { problems.push(`${i}: a shape is gone`); }
					}
					const state = JSON.stringify(draw.toGeoJSON());
					if (state !== states[states.length - 1]) { states.push(state); }
				}
				const steps = states.length;
				for (let state = states.pop(); state && draw.canUndo && states.length; draw.undo()) {
					if (JSON.stringify(draw.toGeoJSON()) !== state) { problems.push(`undo to ${states.length}`); break; }
					state = states.pop();
				}
				return [problems, steps > 40];
			});
			expect(wrong).toEqual([[], true]);
		});
	});
}

for (const leaflet of ['1', '2'] as const) test.describe(`with a finger, Leaflet ${leaflet}`, () => {
	test.use({leaflet, touch: true});

	test('cutting and merging', async ({app}) => {
		await app.load(polygon(box(200, 200, 150)), polygon(box(450, 200, 150)));
		await app.button('Cut out').tap();
		await app.tap(...box(250, 250, 50));
		await app.button('Finish').tap();
		expect(await areas(app)).toEqual([20000, 22500]);

		await app.button('Merge').tap();
		await app.tap([500, 300]);
		await app.button('Finish').tap();
		expect(await areas(app)).toEqual([42500]);
		await app.page.locator('.ldk-toolbar').getByRole('button', {name: 'Undo'}).tap();
		expect(await areas(app)).toEqual([20000, 22500]);
	});

	test('the map can still be moved after a tap has removed a shape', async ({app, browserName}) => {
		test.skip(browserName !== 'chromium', 'only Chromium can move the map with a finger here');
		await app.load(polygon(box(200, 200, 150)), polygon(box(450, 200, 150)));
		await app.button('Merge').tap();
		await app.tap([250, 300], [500, 300]);
		await app.swipe([400, 450], [300, 450]);
		expect(await app.page.evaluate(() => map.getCenter().lng)).toBeGreaterThan(29.005);
		expect(await app.shapes()).toHaveLength(1);
	});
});
