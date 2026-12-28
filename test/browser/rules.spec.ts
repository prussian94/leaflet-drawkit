import {expect, test, type XY} from './app.ts';

const crossing = 'Edges can\'t cross';
const strict = {shapeOptions: {line: {allowSelfIntersection: false}, polygon: {allowSelfIntersection: false}}};
const square = {type: 'Polygon', points: [[[300, 200], [500, 200], [500, 400], [300, 400], [300, 200]]]};
const corners = square.points[0].slice(0, -1);

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a drawing is done when it has the most points', async ({app}) => {
			await app.restart({shapeOptions: {line: {maxPoints: 3}, polygon: {maxPoints: 2}}});
			await app.button('Line').click();
			await app.click([200, 200], [400, 200], [400, 400], [600, 500]);
			expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [400, 400]]]);
			expect(await app.page.evaluate(() => draw.tool)).toBeNull();
			await app.button('Polygon').click();
			await app.click([500, 100], [600, 100], [600, 200]); // it needs three all the same
			expect((await app.shapes())[1]).toEqual([[500, 100], [600, 100], [600, 200]]);
		});

		test('a shape with the most points gets no more', async ({app}) => {
			await app.page.evaluate(() => { draw.start('line', {maxPoints: 3}); }); // the shape itself keeps the rule
			await app.click([200, 200], [400, 200], [400, 400]);
			expect(await app.hasHandle([400, 300])).toBe(false);
			await app.drag([400, 300], [450, 300]); // moves the line
			expect(await app.shapes()).toEqual([[[250, 200], [450, 200], [450, 400]]]);
			await app.click([450, 200]);
			await app.press('Delete');
			await app.drag([350, 300], [300, 400]);
			expect(await app.shapes()).toEqual([[[250, 200], [300, 400], [450, 400]]]);
		});

		test('a point is refused if an edge would cross another one', async ({app}) => {
			await app.restart(strict);
			const dot = app.page.locator('.ldk-next'), color = () => dot.evaluate(element => getComputedStyle(element).borderTopColor);
			await app.button('Polygon').click();
			await app.click([200, 200], [400, 200], [400, 400]);
			await app.page.mouse.move(250, 380);
			const usual = await color();
			await app.page.mouse.move(300, 100); // across the first edge
			expect(await app.label()).toEqual([crossing]);
			expect(await color()).not.toBe(usual);
			await app.click([300, 100]);
			await app.page.mouse.move(200, 400);
			expect((await app.label())[0]).toBe('Segment 2.88 km');
			expect(await color()).toBe(usual);
			await app.click([200, 400]);
			await app.press('Enter');
			expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [400, 400], [200, 400]]]);
		});

		test('a polygon is only complete if its last edge crosses nothing', async ({app}) => {
			await app.restart(strict);
			const spiral: XY[] = [[300, 250], [400, 250], [400, 350], [200, 350], [200, 150], [500, 150]];
			await app.button('Polygon').click();
			await app.click(...spiral, [500, 400]);
			await expect(app.page.locator('.ldk-message')).toHaveText(crossing);
			await expect(app.button('Finish')).toHaveAttribute('aria-disabled', 'true');
			await app.press('Enter');
			await app.click([302, 251]); // nor on the first point
			expect(await app.shapes()).toEqual([]);
			await app.press('Backspace');
			await expect(app.page.locator('.ldk-message')).toHaveText('Place more points, or finish');
			await app.click([302, 251]);
			expect(await app.shapes()).toEqual([spiral]);
		});

		test('with the most points, the last edge counts at once', async ({app}) => {
			await app.restart({shapeOptions: {polygon: {allowSelfIntersection: false, maxPoints: 4}}});
			await app.button('Polygon').click();
			await app.click([200, 200], [400, 200], [400, 400], [500, 150]); // fine as a fourth point, but not as the last one
			await app.click([500, 150]);
			expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [400, 400], [500, 150]]]);
			await app.button('Polygon').click();
			await app.click([200, 200], [400, 200], [300, 300], [500, 250]);
			expect(await app.shapes()).toHaveLength(1);
			await app.click([200, 300]);
			expect(await app.shapes()).toHaveLength(2);
		});

		test('a corner stops where its edges would cross others', async ({app}) => {
			await app.restart(strict);
			await app.load(square);
			await app.click([450, 350]);
			await app.page.mouse.move(300, 200);
			await app.page.mouse.down();
			await app.page.mouse.move(460, 260, {steps: 4});
			await app.page.mouse.move(540, 300, {steps: 4}); // past the right side
			expect(await app.label()).toEqual([crossing]);
			await app.page.mouse.up();
			expect(await app.label()).toEqual([]);
			expect(await app.shapes()).toEqual([[[480, 270], [500, 200], [500, 400], [300, 400]]]);
			await app.press('Control+z');
			expect(await app.shapes()).toEqual([corners]);

			await app.drag([400, 200], [400, 450]); // a new one, from the middle of the top through the bottom
			const [[, added]] = await app.shapes();
			expect(added![0]).toBe(400);
			expect(added![1]).toBeLessThan(400);
			expect(added![1]).toBeGreaterThan(300);
		});

		test('the arrow keys and Delete keep to the rule too', async ({app}) => {
			await app.restart(strict);
			// without the point at the top, its edge would go right through the dent below
			const dented: XY[] = [[200, 300], [300, 100], [400, 300], [400, 400], [300, 250], [200, 400]];
			await app.load({type: 'Polygon', points: [[...dented, dented[0]]]});
			await app.click([300, 200], [300, 100]);
			await app.press('Delete');
			expect([await app.shapes(), await app.label()]).toEqual([[dented], [crossing]]);
			await expect(app.page.locator('.ldk-bar .ldk-problem')).toHaveText(crossing);

			await app.press('Tab', 'Tab', 'Tab');
			await expect(app.button('Point 5 of 6')).toBeFocused();
			for (let i = 0; i < 16; i++) { await app.press('Shift+ArrowUp'); }
			expect(await app.label()).toEqual([crossing]);
			const [shape] = await app.shapes();
			expect(shape[4]).toEqual([300, 110]);

			// the message goes away by itself
			await expect(app.page.locator('.ldk-label')).toBeHidden();
			expect((await app.bar())[0]).toMatch(/^Perimeter/);
		});

		test('a shape that already crosses can still be edited', async ({app}) => {
			await app.restart(strict);
			const bow = [[300, 200], [500, 400], [500, 200], [300, 400], [300, 200]];
			await app.load({type: 'Polygon', points: [bow]});
			await app.click([330, 300]);
			await app.drag([300, 200], [250, 150]);
			expect((await app.shapes())[0][0]).toEqual([250, 150]);
			await app.drag([500, 400], [520, 100], [400, 100]); // now it doesn't cross any more
			await app.drag([400, 100], [450, 390]); // so it can't again
			const [[, moved]] = await app.shapes();
			expect(moved![1]).toBeLessThan(300);
		});

		test.describe('with a finger', () => {
			test.use({touch: true});

			test('a refused tap says why', async ({app}) => {
				await app.restart(strict);
				await app.button('Polygon').tap();
				await app.tap([200, 200], [400, 200], [400, 400], [300, 100]);
				expect(await app.label()).toEqual([crossing]);
				await expect(app.page.locator('.ldk-bar .ldk-problem')).toHaveText(crossing);
				await app.tap([200, 400]);
				expect([await app.label(), (await app.bar())[0]]).toEqual([[], 'Segment 2.88 km']);
				await app.button('Finish').tap();
				expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [400, 400], [200, 400]]]);
			});
		});
	});
}
