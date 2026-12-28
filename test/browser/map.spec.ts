import {everywhere, expect, test, type XY} from './app.ts';

const square = {type: 'Polygon', points: [[[300, 200], [500, 200], [500, 400], [300, 400], [300, 200]]]};
const corners = square.points[0].slice(0, -1);

everywhere(() => {
	test('destroy leaves the map as it was', async ({app}) => {
		const look = () => app.page.evaluate(() => ({
			container: map.getContainer().childElementCount,
			layers: (() => { // Leaflet's own renderer stays
				let n = 0;
				map.eachLayer(layer => { n += layer instanceof (window as any).L.Renderer ? 0 : 1; });
				return n;
			})(),
			touch: map.getContainer().style.touchAction,
			cursor: [map.getContainer().dataset.ldkCursor, map.getContainer().style.getPropertyValue('--ldk-cursor')],
			pane: map.getPane('drawkit')?.childElementCount
		}));
		await app.page.evaluate(() => { buttons.remove(); draw.destroy(); });
		const empty = await look();
		await app.page.evaluate(() => {
			map.getContainer().style.touchAction = 'pan-y';
			const again = new Drawkit.Draw(map);
			Object.assign(window, {draw: again, buttons: new Drawkit.DrawToolbar(again).addTo(map)});
		});
		await app.load(square);
		await app.click([400, 300]);
		await app.button('Line').click();
		await app.click([200, 200]);
		await app.page.evaluate(() => { draw.destroy(); });
		expect(await look()).toEqual({...empty, touch: 'pan-y'});
		await expect(app.page.locator('.ldk-toolbar')).toHaveCount(0);

		const center = await app.page.evaluate(() => map.getCenter());
		await app.drag([400, 300], [450, 350]);
		expect(await app.page.evaluate(() => map.getCenter())).not.toEqual(center);
		await app.press('Control+z', 'Delete', 'Escape');
	});

	test('the map can be removed while drawing', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 300]);
		await app.page.evaluate(() => { map.remove(); });
		await app.page.mouse.move(400, 300);
		await app.click([400, 300]);
		await app.press('Enter', 'Control+z');
	});

	test('can be added before the map has a place to show', async ({app}) => {
		await app.page.evaluate(() => {
			const div = document.createElement('div');
			div.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 9999; width: 800px; height: 600px';
			document.body.append(div);
			const L = (window as any).L, other = new L.Map(div);
			const its = new Drawkit.Draw(other);
			its.load({type: 'LineString', coordinates: [[29, 41], [29.02, 41]]});
			its.start('line');
			Object.assign(window, {map: other, draw: its});
		});
		await app.page.mouse.move(300, 300);
		await app.page.evaluate(() => { map.setView([41, 29], 13); });
		await app.click([200, 200], [300, 250]);
		await app.press('Enter');
		expect((await app.shapes())[1]).toEqual([[200, 200], [300, 250]]);
	});

	test('with two maps, keys go to the one that was used last', async ({app}) => {
		await app.draw('Marker', [300, 300]);
		await app.page.evaluate(() => {
			const div = document.createElement('div');
			div.style.cssText = 'position: fixed; top: 0; left: 820px; width: 160px; height: 600px';
			document.body.append(div);
			const L = (window as any).L, other = new L.Map(div, {center: [41, 29], zoom: 13});
			Object.assign(window, {second: new Drawkit.Draw(other)});
			(window as any).second.start('marker');
		});
		await app.click([900, 300]);
		await app.page.evaluate(() => { (document.activeElement as HTMLElement).blur(); });
		const counts = () => app.page.evaluate('[draw.shapes.getLayers().length, second.shapes.getLayers().length]');
		expect(await counts()).toEqual([1, 1]);
		await app.press('Control+z');
		expect(await counts()).toEqual([1, 0]);
		await app.click([400, 500]);
		await app.page.evaluate(() => { (document.activeElement as HTMLElement).blur(); });
		await app.press('Control+z');
		expect(await counts()).toEqual([0, 0]);
	});

	test('a shape that the app takes away is not selected any more', async ({app}) => {
		await app.load(square, {type: 'Point', points: [200, 200]});
		await app.click([400, 300]);
		await app.page.evaluate(() => { draw.shapes.getLayers()[0].remove(); });
		expect(await app.selected()).toBe(0);
		await app.click([200, 185]);
		expect(await app.selected()).toBe(1);
		await app.page.evaluate(() => { draw.shapes.clearLayers(); });
		expect(await app.selected()).toBe(0);
		await app.click([400, 300]);
	});

	test('an app can start the next shape when one is done', async ({app}) => {
		await app.page.evaluate(() => { draw.on('create', e => { draw.start(e.shape); }); });
		await app.button('Line').click();
		await app.click([200, 200], [300, 200]);
		await app.press('Enter');
		await app.click([200, 300], [300, 300]);
		await app.press('Enter', 'Escape');
		expect(await app.shapes()).toEqual([[[200, 200], [300, 200]], [[200, 300], [300, 300]]]);
	});

	test('a flick out of the map is a drag, even if the first move is already outside', async ({app}) => {
		const flick = async (x: number, y: number) => {
			await app.page.mouse.move(x, y);
			await app.page.mouse.down();
			await app.page.mouse.move(900, y); // in one step
			await app.page.mouse.up();
		};
		await app.button('Line').click();
		await app.click([600, 100]);
		await flick(780, 300); // pans, and adds no point
		expect(await app.page.evaluate(() => draw.drawing!.form.points)).toHaveLength(1);
		await app.press('Escape');

		await app.load({type: 'LineString', points: [[600, 200], [780, 200]]});
		await app.click([650, 200]);
		await flick(780, 200);
		expect(await app.shapes()).toEqual([[[600, 200], [900, 200]]]);
	});

	test('zooming with the wheel goes on while drawing', async ({app}) => {
		await app.button('Line').click();
		await app.click([400, 300]);
		await app.page.mouse.move(400, 300);
		const zoom = await app.page.evaluate(() => map.getZoom());
		await app.page.mouse.wheel(0, -200);
		await expect.poll(() => app.page.evaluate(() => map.getZoom())).toBeGreaterThan(zoom);
		await app.click([600, 300]);
		await app.press('Enter');
		const [[first, second]] = await app.shapes(); // it zoomed around the first point, which Leaflet does to the pixel
		expect(Math.hypot(first![0] - 400, first![1] - 300)).toBeLessThan(2);
		expect(second).toEqual([600, 300]);
	});

	test('a style with its own renderer keeps that renderer', async ({app}) => {
		const count = await app.page.evaluate(() => {
			const L = (window as any).L, renderer = new L.Canvas();
			new L.Polyline([[41, 29], [41.01, 29.01]], {renderer}).addTo(map);
			draw.start('line', {renderer}).stop();
			return map.hasLayer(renderer);
		});
		expect(count).toBe(true);
	});

	test('right-clicking elsewhere still reaches the app', async ({app}) => {
		await app.load(square);
		await app.page.evaluate(() => {
			let count = 0;
			draw.shapes.getLayers()[0].on('contextmenu', () => { count++; });
			map.on('contextmenu', () => { count++; });
			Object.assign(window, {menus: () => count});
		});
		await app.click([400, 300]);
		await app.page.mouse.click(400, 300, {button: 'right'});
		expect(await app.page.evaluate('menus()')).toBe(2);
		await app.page.mouse.click(300, 200, {button: 'right'}); // a corner
		expect(await app.page.evaluate('menus()')).toBe(2);
	});

	test('the toolbar is light or dark, like the page', async ({app}) => {
		const shades = await app.page.evaluate(() => ['', 'light', 'dark'].map(scheme => {
			document.documentElement.style.colorScheme = scheme;
			const {backgroundColor, color} = getComputedStyle(document.querySelector('.ldk-group')!);
			const canvas = document.createElement('canvas').getContext('2d')!; // it can read every way to write a color
			return [backgroundColor, color].map(name => {
				canvas.clearRect(0, 0, 1, 1);
				canvas.fillStyle = name;
				canvas.fillRect(0, 0, 1, 1);
				const [r, g, b, alpha] = canvas.getImageData(0, 0, 1, 1).data;
				return alpha < 255 ? 'see-through' : (r + g + b) / 3 > 127 ? 'light' : 'dark';
			}).join(' with ');
		}));
		expect(shades).toEqual(['light with dark', 'light with dark', 'dark with light']);
	});

	test('the toolbar shows what can be done', async ({app}) => {
		const disabled = (name: string) => app.button(name).getAttribute('aria-disabled');
		expect([await disabled('Undo'), await disabled('Redo'), await disabled('Delete shape')]).toEqual(['true', 'true', 'true']);
		await app.draw('Line', [200, 200], [300, 300]);
		expect([await disabled('Undo'), await disabled('Redo'), await disabled('Delete shape')]).toEqual(['false', 'true', 'false']);
		await app.button('Undo').click();
		expect([await disabled('Undo'), await disabled('Redo'), await disabled('Delete shape')]).toEqual(['true', 'false', 'true']);
		await expect(app.button('Select')).toHaveAttribute('aria-pressed', 'true');
		await app.button('Polygon').click();
		await expect(app.button('Polygon')).toHaveAttribute('aria-pressed', 'true');
		await app.button('Polygon').click();
		await expect(app.button('Polygon')).toHaveAttribute('aria-pressed', 'false');
	});

	test('the toolbar fits on low maps', async ({app}) => {
		const problems = await app.page.evaluate(async () => {
			const found: string[] = [], container = map.getContainer();
			const frame = () => new Promise(requestAnimationFrame);
			container.style.setProperty('--ldk-size', '44px'); // as on a phone
			for (const position of ['topleft', 'topright', 'bottomright'] as const) {
				const few = {tools: ['line', 'polygon', 'marker']} as const;
				const many = {actions: ['undo', 'redo', 'cut', 'split', 'merge', 'remove', 'clear', 'snap']} as const;
				for (const [count, options] of [[3 + 6, few], [14 + 6, {}], [14 + 8, many]] as const) {
					buttons.remove();
					Object.assign(window, {buttons: new Drawkit.DrawToolbar(draw, {position, ...options}).addTo(map)});
					for (const height of [600, 320, 240]) {
						container.style.height = `${height}px`;
						await frame();
						await frame();
						const all = [...document.querySelectorAll('.ldk-toolbar .ldk-button, .leaflet-control-zoom')];
						const boxes = all.map(element => element.getBoundingClientRect());
						const out = boxes.filter(b => b.left < 0 || b.top < 0 || b.right > 800 || b.bottom > height).length;
						const overlaps = boxes.filter((a, i) => boxes.some((b, j) => j > i &&
							a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).length;
						const columns = new Set(boxes.slice(1).map(b => Math.round(b.left))).size;
						const hasRoom = count * 44 + 138 <= height; // for one column, with the zoom buttons
						if (all.length !== count + 2 || out || overlaps || (columns === 1) !== hasRoom) {
							const tops = [container.getBoundingClientRect(), ...boxes].map(b => Math.round(b.top)).join(' ');
							found.push(`${position}, ${count} buttons, ${height} px: ${out} out, ${overlaps} overlap, ${columns} columns, tops ${tops}`);
						}
					}
				}
			}
			return found;
		});
		expect(problems).toEqual([]);
	});

	test.describe('with animations', () => {
		test.use({animate: true});

		test('handles hide while the map zooms, and are right afterwards', async ({app}) => {
			await app.load(square);
			await app.click([400, 300]);
			const isHidden = await app.page.evaluate(() => new Promise<boolean>(resolve => {
				// right when the animation starts, because it can be over before the next look at the page
				map.once('zoomanim', () => { queueMicrotask(() => resolve(!document.querySelector('.ldk-handles')?.checkVisibility({visibilityProperty: true}))); });
				map.zoomIn();
			}));
			expect(isHidden).toBe(true);
			await expect(app.page.locator('.ldk-handles')).toBeVisible();
			await app.drag([600, 100], [650, 60]);
			expect(await app.shapes()).toEqual([[[200, 100], [650, 60], [600, 500], [200, 500]]]);
			await app.press('Control+z');
			await app.page.evaluate(() => { map.setZoom(13, {animate: false}); });
			expect(await app.shapes()).toEqual([corners]);
		});
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('styles that a page has for all its elements do not reach ours', async ({app}) => {
			const look = async () => {
				const pictures: Buffer[] = [];
				const take = async () => { pictures.push(await app.page.screenshot({clip: {x: 0, y: 0, width: 800, height: 600}})); };
				await app.button('Polygon').click();
				await app.click([300, 200], [500, 200], [500, 400]);
				await app.page.mouse.move(350, 420);
				await take();
				await app.press('Enter');
				await take();
				await app.button('Redo').hover(); // it's disabled, but has a tooltip
				await take();
				await app.press('Escape');
				await take();
				await app.page.evaluate(() => { draw.clear(); });
				return pictures;
			};
			await app.page.evaluate(() => { // what isn't ours may change
				document.getElementById('outside')?.remove();
				map.zoomControl.remove();
				map.attributionControl.remove();
			});
			const before = await look();
			await app.page.addStyleTag({content: `
				button { display: flex; width: 100%; min-height: 50px; margin: 9px; padding: 9px; border: 2px solid; background: teal; }
				[type=button] { box-shadow: 0 0 9px red; letter-spacing: 9px; text-transform: uppercase; }
				button:enabled:hover { background: orange; }
				canvas { display: block; border: 2px solid; background: white; }
				span, b { color: red; font-size: 30px; }
			`});
			const after = await look();
			expect(await app.page.evaluate(async pictures => {
				const [a, b] = await Promise.all(pictures.map(all => Promise.all(all.map(async png => {
					const image = new Image();
					image.src = `data:image/png;base64,${png}`;
					await image.decode();
					const canvas = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height});
					const ctx = canvas.getContext('2d')!;
					ctx.drawImage(image, 0, 0);
					return ctx.getImageData(0, 0, image.width, image.height).data;
				}))));
				// browsers don't always smooth round corners in the same way, but nobody can see that
				return a.map((picture, i) => picture.filter((value, k) => Math.abs(value - b[i][k]) > 50).length);
			}, [before, after].map(all => all.map(png => png.toString('base64'))))).toEqual([0, 0, 0, 0]);
		});

		test('it does not matter if Leaflet\'s styles are loaded after ours', async ({app}) => {
			await app.page.evaluate(() => new Promise(resolve => {
				const styles = document.querySelector('link[href$="leaflet.css"]')!;
				styles.addEventListener('load', resolve);
				document.head.append(styles);
			}));
			const cursor = () => app.page.evaluate(() => getComputedStyle(map.getContainer()).cursor);
			await app.button('Line').click();
			await app.page.mouse.move(300, 300);
			expect(await cursor()).toBe('crosshair');
			await app.page.mouse.down();
			await app.page.mouse.move(400, 300, {steps: 4});
			expect(await cursor()).toBe('grabbing'); // while it pans
			await app.page.mouse.up();
			expect(await app.page.evaluate(() => getComputedStyle(map.getPane('drawkit')!).zIndex)).toBe('630');
		});

		test('in high contrast mode, the active tool and the marked point stand out', async ({app, browserName}) => {
			test.skip(browserName === 'webkit', 'it has no such mode');
			await app.page.emulateMedia({forcedColors: 'active'});
			await app.load(square);
			await app.click([400, 300], [300, 200]);
			const background = (name: string) => app.button(name).evaluate(button => getComputedStyle(button).backgroundColor);
			expect(await background('Select')).not.toBe(await background('Line'));
			const colorAt = (place: XY) => app.page.evaluate(([x, y]) => {
				const canvas = document.querySelector<HTMLCanvasElement>('.ldk-handles')!, scale = canvas.width / 800;
				return canvas.getContext('2d')!.getImageData(x * scale, y * scale, 1, 1).data.join();
			}, place);
			expect(await colorAt([300, 200])).not.toBe(await colorAt([500, 200]));
			await app.page.emulateMedia({forcedColors: null});
		});

		for (const way of ['the map', 'the drawing']) {
			test(`an app can remove ${way} as soon as something happens`, async ({app}) => {
				test.slow(); // it loads the page many times
				const steps: {[event: string]: () => Promise<void>} = {
					'create by clicks': () => app.draw('Line', [200, 200], [300, 300]),
					'create by dragging': async () => { await app.button('Circle').click(); await app.drag([200, 200], [300, 300]); },
					'update by dragging': async () => { await app.click([400, 300]); await app.drag([500, 200], [600, 150]); },
					'change by dragging': async () => { await app.click([400, 300]); await app.drag([500, 200], [600, 150]); },
					'update by keys': async () => { await app.click([400, 300], [500, 200]); await app.press('ArrowUp', 'ArrowUp'); },
					'remove by keys': async () => { await app.click([400, 300]); await app.press('Delete', 'Control+z'); },
					'select by clicks': () => app.click([400, 300], [100, 500]),
					'point by clicks': async () => { await app.button('Line').click(); await app.click([200, 200], [300, 300]); },
					'tool by clicks': async () => { await app.button('Rectangle').click(); await app.click([200, 200], [300, 300]); }
				};
				const url = app.page.url();
				for (const [name, run] of Object.entries(steps)) {
					await app.page.goto(url);
					await app.page.waitForFunction('window.ready');
					await app.load(square);
					await app.page.evaluate(([event, way]) => {
						draw.once(event as 'create', () => { if (way === 'the map') { map.remove(); } else { draw.destroy(); } });
						window.addEventListener('error', e => { console.error(`${event}: ${e.message}`); });
					}, [name.split(' ')[0], way]);
					await run();
					await app.page.mouse.move(420, 320);
				}
			});
		}
	});
}
