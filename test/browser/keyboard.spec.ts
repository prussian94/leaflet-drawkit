import {everywhere, expect, test} from './app.ts';

const square = {type: 'Polygon', points: [[[300, 200], [500, 200], [500, 400], [300, 400], [300, 200]]]};
const corners = square.points[0].slice(0, -1);

everywhere(() => {
	test('Tab goes to the corners, and the arrow keys move them', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.press('Tab');
		await expect(app.button('Point 1 of 4')).toBeFocused();
		await app.press('Tab');
		await expect(app.button('Point 2 of 4')).toBeFocused();
		await app.press('ArrowRight', 'Shift+ArrowUp');
		expect(await app.shapes()).toEqual([[[300, 200], [501, 190], [500, 400], [300, 400]]]);
		expect(await app.events()).toBe('select update update');
		await app.press('Delete');
		expect(await app.shapes()).toEqual([[[300, 200], [500, 400], [300, 400]]]);
		await app.press('Control+z', 'Control+z', 'Control+z');
		expect(await app.shapes()).toEqual([corners]);
	});

	test('Tab leaves the shape after the last corner', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.press('Tab', 'Tab', 'Tab', 'Tab');
		await expect(app.button('Point 4 of 4')).toBeFocused();
		await app.press('Tab');
		await expect(app.page.locator('.ldk-handle')).not.toBeFocused();
	});

	test('Tab goes to the selected shape before it goes to markers', async ({app}) => {
		await app.load({type: 'Point', points: [200, 100]}, square);
		await app.click([400, 300]);
		await app.press('Tab');
		await expect(app.button('Point 1 of 4')).toBeFocused();
		await app.press('Tab', 'Tab', 'Tab', 'Tab');
		await expect(app.button('Whole shape')).toBeFocused();
		await app.press('Tab');
		await expect(app.page.locator('.leaflet-marker-icon')).toBeFocused();
	});

	test('after dragging a corner or a marker, the arrow keys go on from there', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([500, 200], [550, 150]);
		await app.press('ArrowUp', 'Shift+ArrowRight');
		expect(await app.shapes()).toEqual([[[300, 200], [560, 149], [500, 400], [300, 400]]]);
		await app.load({type: 'Point', points: [300, 300]});
		await app.drag([300, 285], [350, 285]);
		await app.press('ArrowDown');
		expect(await app.shapes()).toEqual([[[350, 301]]]);
	});

	test('Enter on a corner does nothing, and the shape stays selected', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.press('Tab', 'Enter', 'Space');
		await expect(app.button('Point 1 of 4')).toBeFocused();
		expect([await app.selected(), await app.events()]).toEqual([1, 'select']);
	});

	test('holding an arrow key down is one change', async ({app}) => {
		await app.load(square);
		await app.click([400, 300], [500, 200]);
		for (let i = 0; i < 5; i++) { await app.page.keyboard.down('ArrowRight'); }
		await app.page.keyboard.up('ArrowRight');
		expect((await app.shapes())[0][1]).toEqual([505, 200]);
		expect(await app.events()).toBe('select update');
		await app.press('Control+z');
		expect(await app.shapes()).toEqual([corners]);
	});

	test('Escape goes back one step at a time', async ({app}) => {
		await app.load(square);
		await app.click([400, 300], [500, 200]);
		await expect(app.button('Delete point')).toBeVisible();
		await app.press('Escape');
		await expect(app.button('Delete shape')).toBeVisible();
		expect(await app.selected()).toBe(1);
		await app.press('Escape');
		expect(await app.selected()).toBe(0);
	});

	test('Enter on a marker selects it, and then the arrow keys move it', async ({app}) => {
		await app.load({type: 'Point', points: [300, 300]});
		await app.page.locator('.leaflet-marker-icon').focus();
		await app.press('Enter');
		expect(await app.selected()).toBe(1);
		await app.press('Shift+ArrowRight', 'ArrowDown');
		expect(await app.shapes()).toEqual([[[310, 301]]]);
		await app.press('Delete');
		expect(await app.shapes()).toEqual([]);
	});

	test('Enter finishes a drawing even though a toolbar button was pressed last', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 250], [400, 200]);
		await app.press('Enter');
		expect(await app.shapes()).toHaveLength(1);
		expect(await app.page.evaluate(() => draw.tool)).toBeNull();
	});

	test('keys work when drawing was started outside the map', async ({app}) => {
		await app.page.evaluate(() => {
			document.getElementById('outside')!.addEventListener('click', () => { draw.start('line'); });
		});
		await app.page.locator('#outside').click();
		await app.click([200, 200], [300, 250], [400, 200]);
		await app.press('Backspace', 'Enter');
		expect(await app.shapes()).toEqual([[[200, 200], [300, 250]]]);
	});

	test('undo works right after a button outside the map cleared the drawing', async ({app}) => {
		await app.load(square);
		await app.page.evaluate(() => {
			document.getElementById('outside')!.addEventListener('click', () => { draw.clear(); });
		});
		await app.page.locator('#outside').click();
		expect(await app.shapes()).toEqual([]);
		await app.press('Control+z');
		expect(await app.shapes()).toEqual([corners]);
		await app.press('Delete'); // that button may still have the focus, and then this isn't for the map
		await app.page.locator('#outside').focus();
		await app.press('Control+z', 'Delete');
		expect(await app.page.evaluate(() => document.activeElement?.id)).toBe('outside');
	});

	test('without anything to undo, Ctrl+Z is left to the page, but not on the map', async ({app}) => {
		const isLeft = (selector: string) => app.page.evaluate(where => document.querySelector(where)!.dispatchEvent(
			new KeyboardEvent('keydown', {key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true})), selector);
		await app.draw('Marker', [300, 300]);
		expect(await isLeft('body')).toBe(false);
		expect(await app.shapes()).toEqual([]);
		expect(await isLeft('body')).toBe(true);
		expect(await isLeft('#map')).toBe(false); // the browser would undo what was typed in a text field
	});

	test('keys pressed in a text field are not for the map', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 250]);
		await app.page.locator('#text').click();
		await app.press('a', 'Backspace', 'Control+z', 'Delete', 'Escape');
		expect(await app.page.evaluate(() => draw.tool)).toBe('line');
		await app.button('Finish').click();
		expect(await app.shapes()).toEqual([[[200, 200], [300, 250]]]);
	});

	test('undo works on keyboards without Latin letters', async ({app}) => {
		await app.draw('Marker', [300, 300]);
		await app.page.evaluate(() => {
			map.getContainer().dispatchEvent(new KeyboardEvent('keydown', {key: 'я', code: 'KeyZ', ctrlKey: true, bubbles: true}));
		});
		expect(await app.shapes()).toEqual([]);
	});

	test('a dialog around the map only sees Escape when the map has no use for it', async ({app}) => {
		await app.page.evaluate(() => {
			let count = 0;
			document.body.addEventListener('keydown', e => { if (e.key === 'Escape') { count++; } });
			Object.assign(window, {escapes: () => count});
		});
		await app.button('Line').click();
		await app.press('Escape');
		expect(await app.page.evaluate('escapes()')).toBe(0);
		await app.press('Escape');
		expect(await app.page.evaluate('escapes()')).toBe(1);
	});

	test('the arrow keys move between the toolbar buttons', async ({app}) => {
		await app.button('Select').focus();
		await app.press('ArrowDown', 'ArrowDown');
		await expect(app.button('Polygon')).toBeFocused();
		await app.press('End');
		await expect(app.button('Delete shape')).toBeFocused();
		await app.press('ArrowDown');
		await expect(app.button('Select')).toBeFocused();
		await app.press('ArrowDown', 'Enter');
		expect(await app.page.evaluate(() => draw.tool)).toBe('line');
		// and there's only one stop for Tab
		await expect(app.page.locator('.ldk-toolbar [tabindex="0"]')).toHaveCount(1);
	});
});
