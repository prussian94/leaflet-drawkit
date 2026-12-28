import {random} from '../random.ts';
import {everywhere, expect, test, type XY} from './app.ts';

// Does random things, and checks after each one that an app has the same shapes if it only listens to the events.

const tools = [
	'Line', 'Polygon', 'Rectangle', 'Circle', 'Ellipse', 'Arc', 'Sector', 'Arrow', 'Corridor', 'Orbit', 'Marker', 'Dot', 'Marker group',
	'Text', 'Text', 'Cut out', 'Cut out', 'Split', 'Split', 'Merge'
];

everywhere(() => {
	test('random actions', async ({app, leaflet, renderer}) => {
		test.slow();
		const seed = ['1 svg', '1 canvas', '2 svg', '2 canvas'].indexOf(`${leaflet} ${renderer}`) + 1; // each does other things
		const next = random(seed), int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
		const pick = <T>(list: T[]) => list[int(0, list.length - 1)];
		const place = (): XY => [int(60, 790), int(5, 540)]; // not on a button
		const near = ([x, y]: XY): XY => [Math.max(5, x + int(-90, 90)), Math.max(5, y + int(-90, 90))];

		await app.page.evaluate(() => {
			const copy = new Map<unknown, string>();
			draw.on('create', e => { copy.set(e.feature.id, JSON.stringify(e.feature)); });
			draw.on('update', e => { copy.set(e.feature.id, JSON.stringify(e.feature)); });
			draw.on('remove', e => { copy.delete(e.feature.id); });
			Object.assign(window, {
				shapes: () => ({copied: [...copy.values()].sort(), drawn: draw.toGeoJSON().features.map(f => JSON.stringify(f)).sort()})
			});
		});
		const shapes = () => app.page.evaluate('shapes()') as Promise<{copied: string[]; drawn: string[]}>;

		/** A handle of the selected shape, or any place if there's none. */
		const handle = async (): Promise<XY> => {
			const places = await app.page.evaluate(() => {
				const all: {x: number; y: number}[] = (draw as any).handles.screen?.handles.flat() ?? [];
				return all.map(({x, y}) => map.layerPointToContainerPoint([x, y]))
					.filter(p => p.x > 60 && p.x < 790 && p.y > 5 && p.y < 540).map((p): [number, number] => [p.x, p.y]);
			});
			return places.length ? pick(places) : place();
		};
		const actions: {[name: string]: () => Promise<unknown>} = {
			'click': () => app.click(place()),
			'click a handle': async () => app.click(await handle()),
			'drag a handle': async () => { const from = await handle(); await app.drag(from, near(from)); },
			'drag': () => app.drag(place(), place()),
			'press a key during a drag': async () => {
				const from = await handle();
				await app.page.mouse.move(...from);
				await app.page.mouse.down();
				await app.page.mouse.move(...near(from), {steps: 2});
				await app.press(pick(['Escape', 'Delete', 'Control+z', 'Control+y', 'Enter', 'Tab', 'ArrowUp', 'Shift']));
				await app.page.mouse.move(...near(from));
				await app.page.mouse.up();
			},
			'right-click a handle': async () => app.page.mouse.click(...await handle(), {button: 'right'}),
			'finish': () => app.press('Enter'),
			'press a key': () => app.press(pick(['Escape', 'Delete', 'Tab', 'ArrowUp', 'Shift+ArrowLeft'])),
			'undo': () => app.press('Control+z'),
			'redo': () => app.press('Control+y'),
			'start a tool': () => app.button(pick(tools)).click({force: true}), // it can be disabled, if there's nothing to cut
			'draw with only the keyboard': async () => {
				await app.button(pick(tools)).press('Enter');
				await app.press(...Array.from({length: 5}, () => pick(['ArrowUp', 'ArrowRight', 'Shift+ArrowDown', 'Shift+ArrowLeft', 'Enter', 'Enter', ' '])));
			},
			'choose a shape with the keyboard': async () => {
				await app.page.evaluate(() => { document.querySelector<HTMLElement>('.ldk-picker')?.focus(); });
				await app.press(pick(['ArrowRight', 'ArrowUp']), pick(['Enter', 'Shift+ArrowLeft', 'Delete']));
			},
			'draw by hand': () => app.page.evaluate(() => { draw.freehand = !draw.freehand; }),
			'type': () => app.page.keyboard.type(pick(['Gate 5', '<b>5</b>', ' '])),
			'zoom': () => app.page.evaluate(zoom => { map.setZoom(zoom, {animate: false}); }, pick([12, 13, 14]))
		};
		const names = [...Object.keys(actions), 'click', 'click', 'click', 'drag a handle', 'start a tool'], done: string[] = [];
		// events only tell the app about a text or a number when it's done
		const isTyping = () => app.page.locator('.ldk-words[role=textbox], .ldk-bar input:focus').count();
		for (let i = 0; i < 60; i++) {
			const name = pick(names);
			done.push(name);
			await actions[name]();
			const {copied, drawn} = await shapes();
			if (!await isTyping()) { expect(copied, done.slice(-5).join(', ')).toEqual(drawn); }
			expect((await app.label()).concat(await app.bar()).join(), done.slice(-5).join(', ')).not.toMatch(/NaN|undefined|Infinity/);
		}

		const travel = (way: 'undo' | 'redo') => app.page.evaluate(to => {
			draw.stop().select(null);
			while (to === 'undo' ? draw.canUndo : draw.canRedo) { draw[to](); }
		}, way);
		await travel('redo');
		const all = await shapes();
		await travel('undo');
		expect(await shapes()).toEqual({copied: [], drawn: []});
		await travel('redo');
		expect(await shapes()).toEqual(all);
	});
});
