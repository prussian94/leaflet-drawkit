import {expect, test, type App} from './app.ts';

// Texts, which people type right on the map.

const gate = {type: 'Point', points: [300, 200], shape: {type: 'text', text: 'Gate 5', rotation: 0}};

const says = (app: App, text: string) => expect(app.page.getByText(text, {exact: true})).toBeVisible();
const texts = (app: App) => app.page.evaluate(() => draw.toGeoJSON().features.map(({properties}) => properties.shape.text));
/** Whether someone can type now. */
const isTyping = (app: App) => app.page.evaluate(() => !!document.activeElement?.matches('.ldk-words[role=textbox]'));

/** Where the handle that turns the first text is: above the middle of its top. */
const turn = (app: App) => app.page.evaluate(() => {
	const {offsetHeight} = document.querySelector<HTMLElement>('.ldk-words')!;
	return [300, Math.round(200 - offsetHeight / 2 - 3 - 24)] as [number, number];
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a click places a text, and then people type it', async ({app}) => {
			await app.button('Text').click();
			await says(app, 'Place it on the map');
			await app.click([300, 200]);
			await says(app, 'Type the text, and then finish');
			expect(await isTyping(app)).toBe(true);
			await expect(app.button('Finish')).toHaveAttribute('aria-disabled', 'true');
			await app.page.keyboard.type('Gate 5 (+-) ');
			expect(await app.page.evaluate(() => map.getZoom())).toBe(13); // these keys zoom otherwise
			await app.press('Enter');
			expect(await app.saved()).toEqual([{type: 'text', text: 'Gate 5 (+-)', rotation: 0}]);
			expect(await app.shapes()).toEqual([[[300, 200]]]);
			expect(await app.events()).toBe('tool tool create select');
			expect(await isTyping(app)).toBe(false);
			expect(await app.bar()).toEqual(['Rotation 0.0°', 'Position 41.01294, 28.98279']);
			expect(await app.drafts()).toBe(0); // the draft is gone

			await app.press('Control+z');
			expect(await app.shapes()).toEqual([]);
			await app.press('Control+y');
			expect(await texts(app)).toEqual(['Gate 5 (+-)']);
		});

		test('the button and a click next to it finish a text too', async ({app}) => {
			await app.button('Text').click();
			await app.click([300, 200]);
			await app.page.keyboard.type('One');
			await app.press('Shift+Enter');
			await app.page.keyboard.type('Two');
			await app.button('Finish').click();
			expect(await texts(app)).toEqual(['One\nTwo']);

			await app.button('Text').click();
			await app.click([500, 200]);
			await app.page.keyboard.type('Three');
			await app.click([500, 400]);
			expect(await texts(app)).toEqual(['One\nTwo', 'Three']);
			expect(await app.page.evaluate(() => draw.tool)).toBeNull();

			await app.button('Text').click();
			await app.click([300, 400]);
			await app.page.keyboard.type('Four');
			await app.button('Line').click(); // another tool keeps what was typed
			expect(await texts(app)).toEqual(['One\nTwo', 'Three', 'Four']);
			expect(await app.page.evaluate(() => draw.tool)).toBe('line');
		});

		test('without words, there is no text', async ({app}) => {
			await app.button('Text').click();
			await app.click([300, 200]);
			await app.press('Space', 'Enter');
			expect([await app.shapes(), await isTyping(app)]).toEqual([[], true]);
			await app.click([500, 300]); // somewhere else instead
			await app.page.keyboard.type('Here');
			await app.press('Control+z'); // the browser takes back what was typed, and not the place
			expect([await app.page.locator('.ldk-words').textContent(), await isTyping(app)]).toEqual([expect.stringMatching(/^H?e?r?$/), true]);
			await app.press('Control+a');
			await app.page.keyboard.type('There');
			await app.press('Enter');
			expect([await app.shapes(), await texts(app)]).toEqual([[[[500, 300]]], ['There']]);

			await app.button('Text').click();
			await app.click([300, 200]);
			await app.page.keyboard.type('Never mind');
			await app.press('Escape');
			expect([await texts(app), await app.page.evaluate(() => draw.tool)]).toEqual([['There'], null]);
			await app.button('Text').click();
			await app.click([300, 200]);
			await app.page.keyboard.type('Never mind');
			await app.button('Cancel').click();
			expect(await texts(app)).toEqual(['There']);
		});

		test('the Undo button takes back the place while a text is typed', async ({app}) => {
			await app.button('Text').click();
			await app.click([300, 200]);
			await app.page.keyboard.type('Wrong place');
			await app.page.locator('.ldk-bar').getByRole('button', {name: 'Undo'}).click();
			await says(app, 'Place it on the map');
			expect(await app.page.locator('.ldk-words').count()).toBe(0);
			await app.click([400, 300]);
			await app.page.keyboard.type('Here');
			await app.press('Enter');
			expect([await app.shapes(), await texts(app)]).toEqual([[[[400, 300]]], ['Here']]);
		});

		test('a click on a selected text changes it', async ({app}) => {
			await app.load(gate);
			await app.click([300, 200]);
			expect([await app.selected(), await isTyping(app)]).toEqual([1, false]);
			await app.click([300, 200]);
			expect(await isTyping(app)).toBe(true);
			await app.page.keyboard.type('Gate 6'); // all of it was selected
			expect(await texts(app)).toEqual(['Gate 6']);
			expect(await app.events()).toBe('select');
			await app.press('Enter');
			expect([await app.events(), await app.selected()]).toEqual(['select update', 1]);

			await app.press('Enter'); // it still has the focus, so this starts again
			expect(await isTyping(app)).toBe(true);
			await app.page.keyboard.type('Gate 7');
			await app.press('Escape');
			expect(await texts(app)).toEqual(['Gate 6']);
			await app.press('Control+z');
			expect([await texts(app), await app.events()]).toEqual([['Gate 5'], 'select update update']);
		});

		test('typing ends with a click somewhere else, or when the text is deleted', async ({app}) => {
			await app.load(gate);
			await app.click([300, 200], [300, 200]);
			await app.page.keyboard.type('Gate 8');
			await app.click([500, 400]);
			expect([await texts(app), await app.selected()]).toEqual([['Gate 8'], 0]);
			await app.click([300, 200], [300, 200]);
			await app.press('Delete', 'Enter');
			expect([await texts(app), await app.events()]).toEqual([[], 'select update select select select remove']);
			await app.press('Control+z');
			expect(await texts(app)).toEqual(['Gate 8']);
			await app.click([300, 200]);
			await app.button('Delete shape').click();
			expect(await texts(app)).toEqual([]);
		});

		test('while someone types, the mouse selects words and does not move the text', async ({app}) => {
			await app.load({...gate, shape: {...gate.shape, text: 'A longer text to select'}});
			const selected = () => app.page.evaluate(() => `${getSelection()}`);
			await app.click([300, 200], [300, 200]);
			expect(await selected()).toBe('A longer text to select');
			await app.drag([310, 200], [330, 200], [320, 200]); // what's selected isn't dragged away
			await app.click([350, 200]);
			await app.drag([300, 200], [230, 200], [200, 200]); // this ends next to the text
			expect(await selected()).toMatch(/^A longer t/);
			expect(await selected()).not.toMatch(/select$/);
			expect([await isTyping(app), await app.shapes()]).toEqual([true, [[[300, 200]]]]);
			await app.press('Escape', 'Escape');
			expect(await selected()).toBe('');
			await app.drag([300, 200], [400, 300]);
			expect([await app.shapes(), await app.events()]).toEqual([[[[400, 300]]], 'select select select update']);
		});

		test('a text can be turned, and moved with the keyboard', async ({app}) => {
			await app.load(gate);
			await app.click([300, 200]);
			const [x, y] = await turn(app);
			await app.page.mouse.move(x, y);
			await app.page.mouse.down();
			await app.page.mouse.move(380, 200, {steps: 4});
			expect(await app.label()).toEqual([expect.stringMatching(/^Rotation (89|90)\.\d°$/)]); // the mouse is on whole pixels
			await app.page.mouse.up();
			expect(await app.saved()).toEqual([{...gate.shape, rotation: expect.closeTo(90, 0)}]);
			await app.press('ArrowRight', 'Shift+Tab');
			await expect(app.button('Center')).toBeFocused();
			await app.press('Shift+ArrowDown');
			expect(await app.shapes()).toEqual([[[300, 210]]]);
			expect(await app.saved()).toEqual([{...gate.shape, rotation: 91}]);
			await app.press('Enter');
			expect(await isTyping(app)).toBe(true);
		});

		test('HTML is only text, wherever it comes from', async ({app}) => {
			const text = '<img src=x onerror="hacked = true"> & <b>bold</b>';
			await app.load({...gate, shape: {...gate.shape, text}});
			expect(await app.page.locator('.ldk-words').textContent()).toBe(text);
			const rest = () => app.page.evaluate(() => [document.querySelector('.ldk-words')!.innerHTML, 'hacked' in window]);
			await app.click([300, 200], [300, 200]);
			await app.page.evaluate(() => { // as if someone had pasted it in an old browser
				const words = document.querySelector('.ldk-words')!;
				words.innerHTML = 'Gate <b>5</b>';
				words.dispatchEvent(new InputEvent('input', {bubbles: true}));
			});
			await app.press('Enter');
			expect([await texts(app), await rest()]).toEqual([['Gate 5'], ['Gate 5', false]]);
		});

		test('a text has its own style, and can be drawn with words from the app', async ({app}) => {
			await app.page.evaluate(() => {
				draw.shapeOptions.text = {color: 'rgb(255, 0, 0)', fontSize: '30px', backgroundColor: 'transparent'};
				draw.start('text', {text: 'Depot', rotation: 45});
			});
			await app.click([300, 200]);
			expect(await app.saved()).toEqual([{type: 'text', text: 'Depot', rotation: 45}]);
			expect(await app.page.evaluate(() => {
				const {color, fontSize, backgroundColor} = getComputedStyle(document.querySelector('.ldk-words')!);
				return [color, fontSize, backgroundColor];
			})).toEqual(['rgb(255, 0, 0)', '30px', 'rgba(0, 0, 0, 0)']);

			const changed = await app.page.evaluate(() => {
				const {TextLabel} = Drawkit, label = new TextLabel([41, 29], {text: 'Mine', rotation: 370});
				draw.add(label);
				label.setForm({text: 'Changed'});
				return [label.form.text, label.getElement()!.textContent, draw.measure(label).rotation];
			});
			expect(changed).toEqual(['Changed', 'Changed', 10]);
		});

		test('data without words loads as a marker', async ({app}) => {
			await app.load({...gate, shape: {type: 'text', text: ' '}}, {...gate, shape: {type: 'text'}}, {...gate, shape: {type: 'text', text: 'Yes'}});
			expect(await app.saved()).toEqual([undefined, undefined, {type: 'text', text: 'Yes', rotation: 0}]);
			const before = await app.page.evaluate(() => [draw.toGeoJSON(), draw.shapes.toGeoJSON(7)]);
			expect(before[1]).toEqual(before[0]);
		});

		test('an app can open a popup with the first click on a text', async ({app}) => {
			await app.load(gate);
			await app.page.evaluate(() => { draw.shapes.getLayers()[0].bindPopup('Hello'); });
			await app.click([300, 200]);
			await expect(app.page.locator('.leaflet-popup')).toHaveCount(1);
			const [end, top] = await app.page.evaluate(() => [
				document.querySelector('.leaflet-popup-tip')!.getBoundingClientRect().bottom,
				document.querySelector('.ldk-words')!.getBoundingClientRect().top
			]);
			expect(Math.abs(end - top)).toBeLessThan(5); // it's right above the words
			await app.click([300, 200]);
			expect(await isTyping(app)).toBe(true);
		});

		test('with repeat, the next click places another text', async ({app}) => {
			await app.restart({repeat: true});
			await app.button('Text').click();
			await app.click([300, 200]);
			await app.page.keyboard.type('One');
			await app.press('Enter');
			await app.click([300, 300]);
			await app.page.keyboard.type('Two');
			await app.click([300, 400]); // this ends the second one, and places the third
			await app.page.keyboard.type('Three');
			await app.press('Enter');
			expect(await texts(app)).toEqual(['One', 'Two', 'Three']);
		});
	});
}

test.describe('with a finger', () => {
	test.use({touch: true});

	test('a tap places a text, and another one changes it', async ({app}) => {
		await app.button('Text').tap();
		await app.tap([300, 200]);
		expect(await isTyping(app)).toBe(true);
		await app.page.keyboard.type('Gate 5');
		await app.button('Finish').tap();
		expect(await texts(app)).toEqual(['Gate 5']);
		await app.tap([300, 200]);
		expect(await isTyping(app)).toBe(true);
		await app.page.keyboard.type('Gate 6');
		await app.tap([500, 400]);
		expect([await texts(app), await app.selected()]).toEqual([['Gate 6'], 0]);
	});
});
