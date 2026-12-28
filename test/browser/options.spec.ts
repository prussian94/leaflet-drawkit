import {expect, test} from './app.ts';

const square = {type: 'Polygon', points: [[[300, 200], [500, 200], [500, 400], [300, 400], [300, 200]]]};
const corners = square.points[0].slice(0, -1);

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a tool can stay for the next shape', async ({app}) => {
			await app.restart({repeat: true});
			await app.page.evaluate(() => { draw.on('tool', e => { log.push(['tool', e.tool]); }); });
			await app.button('Rectangle').click();
			await app.click([200, 200], [300, 300]);
			await app.drag([400, 200], [450, 250], [500, 300]);
			await app.button('Marker').click();
			await app.click([200, 450], [300, 450]);
			await app.button('Line').click();
			await app.click([400, 450], [500, 450]);
			await app.press('Enter');
			await app.click([400, 500], [500, 500], [500, 500]);
			expect(await app.shapes()).toHaveLength(6);
			expect([await app.selected(), await app.events()]).toEqual([0, 'tool tool tool tool tool']);
			await app.press('Control+z'); // the last line, and not one of its points
			expect(await app.shapes()).toHaveLength(5);
			await app.press('Escape');
			expect(await app.page.evaluate(() => draw.tool)).toBeNull();
			expect(await app.drafts()).toBe(0); // and no drafts

			await app.page.evaluate(() => { draw.repeat = ['marker']; });
			await app.draw('Marker', [600, 200], [650, 200]);
			await app.draw('Rectangle', [600, 300], [700, 400]);
			expect(await app.shapes()).toHaveLength(8);
			expect([await app.page.evaluate(() => draw.tool), await app.selected()]).toEqual([null, 1]);
		});

		test('shapes can be locked', async ({app}) => {
			await app.restart({editable: false});
			await app.load({type: 'Point', points: [200, 200]}, square);
			await app.click([400, 300], [200, 185]);
			expect(await app.selected()).toBe(0);
			await app.drag([200, 185], [250, 235]); // the marker doesn't come off the map
			expect(await app.shapes()).toEqual([[[250, 250]], [[350, 250], [550, 250], [550, 450], [350, 450]]]);
			await expect(app.button('Select')).toBeHidden();
			await expect(app.button('Delete shape')).toBeHidden();
			await app.button('Line').focus();
			await app.press('Home');
			await expect(app.button('Line')).toBeFocused();
			await app.draw('Dot', [600, 100]); // drawing still works
			expect(await app.shapes()).toHaveLength(3);
			expect(await app.selected()).toBe(0);

			await app.page.evaluate(() => { draw.editable = true; });
			await expect(app.button('Select')).toBeVisible();
			await app.click([450, 350]);
			expect(await app.selected()).toBe(1);
			await app.page.evaluate(() => { draw.editable = false; });
			expect(await app.selected()).toBe(0);
			expect(await app.hasHandle([350, 250])).toBe(false);
		});

		test('the selected shape can have its own style', async ({app}) => {
			await app.restart({selectedStyle: {color: 'red', dashArray: '6 6'}});
			await app.load(square);
			const look = () => app.page.evaluate(() => {
				const {color, dashArray = null} = (draw.shapes.getLayers()[0] as any).options;
				return [color, dashArray];
			});
			const [usual] = await look();
			await app.click([400, 300]);
			expect(await look()).toEqual(['red', '6 6']);
			await app.press('Escape');
			expect(await look()).toEqual([usual, null]);
			await app.click([400, 300]);
			await app.page.evaluate(() => { (draw.selected[0] as any).setStyle({color: 'green'}); }); // the app wants another one
			await app.press('Escape');
			expect(await look()).toEqual(['green', null]);

			await app.load({type: 'Point', points: [200, 200]}); // markers have no such style
			await app.click([200, 185]);
			await app.press('Escape');
			await app.page.evaluate(() => { draw.selectedStyle = null; });
			await app.load(square);
			await app.click([400, 300]);
			expect(await look()).toEqual([usual, null]);
		});

		test('the options for new shapes can change', async ({app}) => {
			await app.page.evaluate(() => { draw.shapeOptions.rectangle = {color: 'red', weight: 9}; });
			await app.draw('Rectangle', [200, 200], [300, 300]);
			await app.page.evaluate(() => {
				draw.shapeOptions = {circle: {color: 'blue'}};
				draw.start('circle', {weight: 5});
			});
			await app.click([500, 300], [550, 300]);
			const styles = await app.page.evaluate(() => draw.shapes.getLayers().map((l: any) => [l.options.color, l.options.weight]));
			expect(styles).toEqual([['red', 9], ['blue', 5]]);
		});

		test('an app can place points, and hears about each one', async ({app}) => {
			const points = await app.page.evaluate(() => {
				const seen: string[] = [], at = (x: number, y: number) => map.containerPointToLatLng([x, y]);
				draw.on('point', ({shape, points}) => { seen.push(`${shape} ${points.length}`); });
				draw.start('polygon').addPoint(at(200, 200)).addPoint(at(300, 200)).addPoint(at(400, 200)).undo();
				draw.addPoint(at(300, 300)).finish();
				draw.start('rectangle').addPoint(at(400, 300)).undo().redo().addPoint(at(500, 400));
				draw.start('marker').addPoint(at(600, 300)).addPoint(at(0, 0)); // it's done, so the last one does nothing
				return seen;
			});
			expect(points).toEqual([
				'polygon 1', 'polygon 2', 'polygon 3', 'polygon 2', 'polygon 3', 'rectangle 1', 'rectangle 0', 'rectangle 1'
			]);
			expect(await app.shapes()).toEqual([
				[[200, 200], [300, 200], [300, 300]], [[400, 400], [400, 300], [500, 300], [500, 400]], [[600, 300]]
			]);
		});

		test('the toolbar can have other buttons', async ({app}) => {
			await app.restart({}, {tools: ['circle', 'line'], actions: ['clear', 'undo']});
			const names = await app.page.evaluate(() =>
				[...document.querySelectorAll('.ldk-toolbar button')].map(button => button.getAttribute('aria-label')));
			expect(names).toEqual(['Select', 'Circle', 'Line', 'Delete all', 'Undo']);
			await expect(app.button('Delete all')).toHaveAttribute('aria-disabled', 'true');
			await app.load(square, {type: 'Point', points: [200, 200]});
			await app.button('Delete all').click();
			expect(await app.shapes()).toEqual([]);
			await app.button('Undo').click();
			expect(await app.shapes()).toEqual([corners, [[200, 200]]]);
		});
	});
}
