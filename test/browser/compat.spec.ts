import {resolve} from 'node:path';
import type {Page} from '@playwright/test';
import type * as L from 'leaflet';
import {expect, test as base, watch} from './app.ts';

// The import for apps that use leaflet-draw, from the finished package. Leaflet 1.9 has script tags here, as most of these apps do,
// and Leaflet 2.0 has modules.

/** The script of docs/examples/basic.html in leaflet-draw 1.0.4 (MIT license), as it is. Only the size of the map is ours. */
const basic = `
	var osmUrl = 'http://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
			osmAttrib = '&copy; <a href="http://openstreetmap.org/copyright">OpenStreetMap</a> contributors',
			osm = L.tileLayer(osmUrl, {maxZoom: 18, attribution: osmAttrib}),
			map = new L.Map('map', {layers: [osm], center: new L.LatLng(-37.7772, 175.2756), zoom: 15});

	var drawnItems = new L.FeatureGroup();
	map.addLayer(drawnItems);

	// Set the title to show on the polygon button
	L.drawLocal.draw.toolbar.buttons.polygon = 'Draw a sexy polygon!';

	var drawControl = new L.Control.Draw({
		position: 'topright',
		draw: {
			polyline: false,
			polygon: false,
			circle: false,
			marker: true
		},
		edit: {
			featureGroup: drawnItems,
			remove: true
		}
	});
	map.addControl(drawControl);

	map.on(L.Draw.Event.CREATED, function (e) {
		var type = e.layerType,
				layer = e.layer;

		if (type === 'marker') {
			layer.bindPopup('A popup!');
		}

		drawnItems.addLayer(layer);
	});

	map.on(L.Draw.Event.EDITED, function (e) {
		var layers = e.layers;
		var countOfEditedLayers = 0;
		layers.eachLayer(function (layer) {
			countOfEditedLayers++;
		});
		console.log("Edited " + countOfEditedLayers + " layers");
	});

	L.DomUtil.get('changeColor').onclick = function () {
		drawControl.setDrawingOptions({rectangle: {shapeOptions: {color: '#004a80'}}});
	};
`;

const page = (scripts: string) => `<!doctype html>
	<meta charset="utf-8">
	<link rel="stylesheet" href="/node_modules/leaflet/dist/leaflet.css">
	<link rel="stylesheet" href="/dist/style.css">
	<body style="margin: 0">
	<div id="map" style="width: 800px; height: 600px"></div>
	<button id="changeColor">Rectangle -> Blue</button>
	${scripts}`;

const scriptTags = (leaflet: string) => `
	<script src="/node_modules/${leaflet}"></script>
	<script src="/dist/leaflet-drawkit.global.js"></script>
	<script src="/dist/compat.global.js"></script>`;

const modules = `
	<script type="importmap">
		{"imports": {
			"leaflet": "/node_modules/leaflet-v2/dist/leaflet.js", "leaflet-drawkit": "/dist/leaflet-drawkit.js",
			"leaflet-drawkit/compat": "/dist/compat.js"
		}}
	</script>
	<script type="module">
		import * as Leaflet from 'leaflet';
		import * as Compat from 'leaflet-drawkit/compat';
		window.L = {...Leaflet, ...Compat};
	</script>`;

async function open(tab: Page, html: string): Promise<string[]> {
	const errors = watch(tab);
	await tab.route(/tile\.openstreetmap\.org/, route => route.abort());
	await tab.route('http://compat.test/**', route => {
		const {pathname} = new URL(route.request().url());
		return pathname === '/' ?
			route.fulfill({contentType: 'text/html', body: page(html)}) :
			route.fulfill({path: resolve(`.${pathname}`)});
	});
	await tab.goto('http://compat.test/');
	return errors;
}

/** What's on the page: Leaflet with everything that this adds, and what the test itself puts there. */
declare const window: {
	L: typeof L & {
		Control: {Draw: new (options?: object) => any};
		Draw: {[name: string]: new (map: L.Map, options?: object) => any} & {Event: {[name: string]: string}};
		EditToolbar: {[name: string]: new (map: L.Map, options: object) => any};
		GeometryUtil: any;
		drawLocal: any;
	};
	map: L.Map;
	items: L.FeatureGroup;
	control: any;
	log: [string, string][];
	[name: string]: any;
};

interface Compat {
	/** Puts a map with a control on the page, and adds what people draw to `items`, as apps do. */
	start(options?: {draw?: object | false; edit?: object | false; drawkit?: object; map?: object}): Promise<void>;
	click(...points: [x: number, y: number][]): Promise<void>;
	drag(from: [x: number, y: number], ...to: [x: number, y: number][]): Promise<void>;
	/** The events since the last time, each with what it's about. */
	events(): Promise<[string, string][]>;
}

const test = base.extend<{tab: Page; on: Compat}>({
	tab: async ({leaflet, page: tab}, use) => {
		const errors = await open(tab, leaflet === '1' ? scriptTags('leaflet/dist/leaflet.js') : modules);
		await use(tab);
		expect(errors).toEqual([]);
	},
	on: async ({tab}, use) => {
		await use({
			start: async (options = {}) => tab.evaluate(({draw, drawkit, edit, map: more}) => {
				const {L} = window, still = {inertia: false, zoomAnimation: false}; // tests would have to wait until the map stops
				const map = new L.Map('map', {center: [41, 29], zoom: 13, renderer: new L.SVG(), ...still, ...more});
				const items = new L.FeatureGroup().addTo(map), log: [string, string][] = [];
				const names = Object.values(L.Draw.Event).concat('draw:canceled');
				for (const name of names) {
					map.on(name, (e: any) => {
						const about = e.layerType ?? e.handler ?? (e.poly ? 'poly' : e.layers ? `${e.layers.getLayers().length}` : 'layer');
						log.push([name.replace('draw:', ''), about]);
						if (name === 'draw:created') { items.addLayer(e.layer); }
					});
				}
				const control = new L.Control.Draw({
					...draw === undefined ? {} : {draw}, ...edit === false ? {} : {edit: {featureGroup: items, ...edit}}, drawkit
				});
				map.addControl(control);
				Object.assign(window, {map, items, control, log});
			}, {drawkit: {snap: false}, ...options}),
			click: async (...points) => { for (const [x, y] of points) { await tab.mouse.click(x, y); } },
			drag: async ([x, y], ...others) => {
				await tab.mouse.move(x, y);
				await tab.mouse.down();
				for (const [x, y] of others) { await tab.mouse.move(x, y, {steps: 3}); }
				await tab.mouse.up();
			},
			events: () => tab.evaluate(() => window.log.splice(0))
		} as Compat);
	}
});

/** One of our buttons. Leaflet's markers count as buttons too, and they're all called "Marker". */
const button = (tab: Page, name: string) => tab.getByRole('button', {name, exact: true}).and(tab.locator('button'));
const once = (events: [string, string][]) => events.filter((event, i) => `${event}` !== `${events[i - 1]}`);

base('leaflet-draw\'s basic example runs with only its script tags changed', async ({page: tab}) => {
	const errors = await open(tab, `${scriptTags('leaflet/dist/leaflet.js')}<script>${basic}</script>`), said: string[] = [];
	tab.on('console', message => said.push(message.text()));
	await expect(tab.locator('.leaflet-top.leaflet-right .ldk-toolbar')).toBeVisible();
	await expect(button(tab, 'Line')).toHaveCount(0);
	await expect(button(tab, 'Polygon')).toHaveCount(0);

	const get = (code: string) => tab.evaluate(code);
	await button(tab, 'Marker').click();
	await tab.mouse.click(200, 200);
	expect(await get('drawnItems.getLayers().map(layer => layer.getPopup().getContent())')).toEqual(['A popup!']);
	await tab.keyboard.press('Escape');

	await tab.locator('#changeColor').click();
	await button(tab, 'Rectangle').click();
	await tab.mouse.click(300, 200);
	await tab.mouse.click(500, 400);
	expect(await get('drawnItems.getLayers()[1].options.color')).toBe('#004a80');

	await tab.mouse.move(500, 400);
	await tab.mouse.down();
	await tab.mouse.move(450, 350, {steps: 3});
	await tab.mouse.up();
	await expect.poll(() => said.filter(text => text.startsWith('Edited'))).toEqual(['Edited 1 layers']);

	await button(tab, 'Delete shape').click();
	expect(await get('drawnItems.getLayers().length')).toBe(1);
	expect(errors.filter(error => !error.includes('ERR_FAILED') && !error.includes('Failed to load'))).toEqual([]);
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('says what people draw the way leaflet-draw does', async ({on, tab}) => {
			await on.start();
			await button(tab, 'Polygon').click();
			await on.click([200, 200], [300, 200], [300, 300]);
			await button(tab, 'Finish').click();
			expect(await on.events()).toEqual([
				['drawstart', 'polygon'], ['drawvertex', '1'], ['drawvertex', '2'], ['drawvertex', '3'], ['created', 'polygon'],
				['drawstop', 'polygon']
			]);
			const names = {Line: 'polyline', Rectangle: 'rectangle', Circle: 'circle', Marker: 'marker', Dot: 'circlemarker'};
			for (const [name, type] of Object.entries(names)) {
				await button(tab, name).click();
				await on.click([400, 200], [450, 250]);
				if (name === 'Line') { await tab.keyboard.press('Enter'); }
				await tab.keyboard.press('Escape');
				expect((await on.events()).filter(([event]) => event !== 'drawvertex')).toEqual([
					['drawstart', type], ['created', type], ['drawstop', type]
				]);
			}
			expect(await tab.evaluate(() => window.items.getLayers().length)).toBe(6);
		});

		test('Escape cancels a drawing', async ({on, tab}) => {
			await on.start();
			await button(tab, 'Line').click();
			await on.click([200, 200]);
			await tab.keyboard.press('Escape');
			expect(await on.events()).toEqual([
				['drawstart', 'polyline'], ['drawvertex', '1'], ['canceled', 'polyline'], ['drawstop', 'polyline']
			]);
		});

		test('says how people edit', async ({on, tab}) => {
			await on.start();
			await tab.evaluate(() => {
				const {L, items, map} = window, at = (x: number, y: number) => map.containerPointToLatLng([x, y]);
				items.addLayer(new L.Rectangle(new L.LatLngBounds(at(100, 100), at(200, 200))));
				items.addLayer(new L.Circle(at(400, 200), {radius: 700}));
				items.addLayer(new L.Polyline([at(100, 400), at(200, 400)]));
				items.addLayer(new L.CircleMarker(at(600, 100), {radius: 10}));
				items.addLayer(new L.Marker(at(600, 300)));
			});
			const edit = async (select: [number, number], from: [number, number], to: [number, number]) => {
				await on.click(select);
				await on.events();
				await on.drag(from, to);
				return once(await on.events());
			};
			expect(await edit([150, 150], [150, 150], [170, 150])).toEqual([['editstart', 'edit'], ['editmove', 'layer'], ['edited', '1']]);
			expect(await edit([170, 150], [220, 200], [250, 250])).toEqual([['editresize', 'layer'], ['edited', '1']]);
			expect(await edit([400, 200], [400, 200], [420, 200])).toEqual([['editstart', 'edit'], ['editmove', 'layer'], ['edited', '1']]);
			expect(await edit([150, 400], [100, 400], [100, 350])).toEqual([['editstart', 'edit'], ['editvertex', 'poly'], ['edited', '1']]);
			expect(await edit([600, 100], [600, 100], [620, 100])).toEqual([['editstart', 'edit'], ['editmove', 'layer'], ['edited', '1']]);
			expect(await edit([600, 290], [600, 290], [620, 290])).toEqual([['editstart', 'edit'], ['editmove', 'layer'], ['edited', '1']]);
			await on.click([700, 500]);
			expect(await on.events()).toEqual([['editstop', 'edit']]);
			await on.click([170, 150]);
			expect(await on.events(), 'a click alone isn\'t editing, so an app can open a form for example').toEqual([]);
		});

		test('layers get their events too', async ({on, tab}) => {
			await on.start();
			await tab.evaluate(() => {
				const {L, items, map} = window, layer = new L.Circle(map.getCenter(), {radius: 700}).addTo(items), said: string[] = [];
				for (const name of ['editstart', 'editdrag', 'edit', 'deleted']) {
					layer.on(name, () => { if (said.at(-1) !== name) { said.push(name); } });
				}
				Object.assign(window, {said});
			});
			await on.click([400, 300]);
			await on.drag([400, 300], [450, 300]);
			await tab.keyboard.press('Delete');
			expect(await tab.evaluate(() => window.said)).toEqual(['editstart', 'editdrag', 'edit', 'deleted']);
		});

		test('undoing tells the app what to save', async ({on, tab}) => {
			await on.start();
			await button(tab, 'Marker').click();
			await on.click([200, 200]);
			await button(tab, 'Delete shape').click();
			await on.events();
			await tab.keyboard.press('Control+z');
			expect(await on.events()).toEqual([['created', 'marker']]);
			await tab.keyboard.press('Control+z');
			expect(await on.events()).toEqual([['deleted', '1']]);
			expect(await tab.evaluate(() => window.items.getLayers().length)).toBe(0);
		});

		test('an app can drop a new shape', async ({on, tab}) => {
			await on.start();
			await tab.evaluate(() => { window.map.on('draw:created', (e: any) => { window.items.removeLayer(e.layer); }); });
			await button(tab, 'Marker').click();
			await on.click([200, 200]);
			expect(await tab.evaluate(() => {
				const {control: {drawing}, items} = window;
				return [items.getLayers().length, drawing.canUndo, drawing.selected.length];
			})).toEqual([0, false, 0]);
		});

		test('uses the options of the tools', async ({on, tab}) => {
			await on.start({
				draw: {
					polyline: {shapeOptions: {color: 'red'}, maxPoints: 2, metric: false}, polygon: {allowIntersection: false},
					marker: {repeatMode: true}, circlemarker: {radius: 5, color: 'green'}, rectangle: false, circle: undefined
				}
			});
			await expect(button(tab, 'Rectangle')).toHaveCount(0);
			await expect(button(tab, 'Circle')).toHaveCount(0);
			await button(tab, 'Line').click();
			await on.click([200, 200]);
			await tab.mouse.move(250, 200);
			await expect(tab.locator('.ldk-label')).toContainText(/ (ft|mi)/);
			await on.click([300, 200]);
			await button(tab, 'Dot').click();
			await on.click([400, 200]);
			await button(tab, 'Polygon').click();
			await on.click([200, 300], [300, 400], [300, 300], [200, 400]);
			await expect(tab.locator('.ldk-label')).toContainText('cross');
			await tab.keyboard.press('Escape');
			await on.events();

			await button(tab, 'Marker').click();
			await on.click([500, 200], [550, 200]);
			expect(await on.events()).toEqual([
				['drawstart', 'marker'], ['created', 'marker'], ['drawstop', 'marker'], ['drawstart', 'marker'], ['created', 'marker'],
				['drawstop', 'marker'], ['drawstart', 'marker']
			]);
			expect(await tab.evaluate(() => window.items.getLayers().map(({options}: any) => [options.color, options.weight, options.radius])))
				.toEqual([['red', 4, undefined], ['green', 4, 5], [undefined, undefined, undefined], [undefined, undefined, undefined]]);
		});

		test('what leaflet-draw doesn\'t have is in `control.drawing`', async ({on, tab}) => {
			await on.start({draw: {marker: {repeatMode: true}}});
			await button(tab, 'Marker').click();
			await on.click([200, 200]);
			await tab.evaluate(() => { window.control.drawing.start('corridor', {width: 500}); });
			await on.click([300, 300], [400, 300]);
			await tab.keyboard.press('Enter');
			expect(await tab.evaluate(() => [window.control.drawing.tool, window.items.getLayers().length])).toEqual([null, 2]);
			expect((await on.events()).slice(-2)).toEqual([['created', 'corridor'], ['drawstop', 'corridor']]);
		});

		test('apps start tools with their own buttons', async ({on, tab}) => {
			await on.start({draw: false, edit: false});
			await tab.evaluate(() => {
				const {L, map} = window, tool = new L.Draw.Polygon(map, {shapeOptions: {color: 'red'}}), said: string[] = [];
				for (const name of ['enabled', 'disabled']) { tool.on(name, () => said.push(name)); }
				tool.enable();
				Object.assign(window, {tool, said});
			});
			await on.click([200, 200], [300, 200]);
			const [points, isOn] = await tab.evaluate(() => {
				const {L, map, tool} = window;
				tool.addVertex(map.containerPointToLatLng([300, 300]));
				tool.addVertex(new L.LatLng(41, 29));
				tool.deleteLastVertex();
				const isOn = tool.enabled();
				tool.completeShape();
				return [window.items.getLayers().map((layer: any) => layer.getLatLngs()[0].length), [isOn, tool.enabled(), tool.type]];
			});
			expect(points).toEqual([3]);
			expect(isOn).toEqual([true, false, 'polygon']);
			expect(await tab.evaluate(() => window.said)).toEqual(['enabled', 'disabled']);

			await tab.evaluate(() => { window.tool.enable(); window.tool.disable(); });
			expect((await on.events()).slice(-2)).toEqual([['drawstart', 'polygon'], ['drawstop', 'polygon']]);
		});

		test('an app can start the tools of the control', async ({on, tab}) => {
			await on.start();
			await tab.evaluate(() => { window.control._toolbars.draw._modes.rectangle.handler.enable(); });
			await expect(button(tab, 'Rectangle')).toHaveAttribute('aria-pressed', 'true');
			await tab.evaluate(() => { window.control._toolbars.edit._modes.remove.handler.enable(); });
			expect((await on.events()).map(([event]) => event), 'there\'s nothing to delete').toEqual(['drawstart']);
		});

		test('the edit mode saves when the app wants to', async ({on, tab}) => {
			await on.start({edit: {edit: false, remove: false}});
			await tab.evaluate(() => {
				const {L, items, map} = window;
				items.addLayer(new L.Circle(map.getCenter(), {radius: 700}));
				window.mode = new L.EditToolbar.Edit(map, {featureGroup: items});
			});
			const x = 400, y = 300, place = () => tab.evaluate(() => {
				const {x, y} = window.map.latLngToContainerPoint((window.items.getLayers()[0] as L.Circle).getLatLng());
				return [Math.round(x), Math.round(y)];
			});
			await on.click([x, y]);
			await on.drag([x, y], [x + 50, y]);
			await tab.evaluate(() => { window.map.setView([41, 29], 13, {animate: false}); });
			expect(await place(), 'it can\'t be edited yet').toEqual([x, y]);

			await tab.evaluate(() => window.mode.enable());
			await on.click([x, y]);
			await on.drag([x, y], [x + 50, y]);
			await on.drag([x + 50, y], [x + 50, y + 50]);
			expect(once(await on.events())).toEqual([['editstart', 'edit'], ['editmove', 'layer']]);
			expect(await place()).toEqual([x + 50, y + 50]);
			await tab.evaluate(() => window.mode.save());
			expect(await on.events()).toEqual([['edited', '1']]);

			await on.drag([x + 50, y + 50], [x, y]);
			await tab.evaluate(() => { window.mode.revertLayers(); window.mode.disable(); });
			expect(await place()).toEqual([x + 50, y + 50]);
			expect((await on.events()).filter(([event]) => event !== 'editmove')).toEqual([['editstop', 'edit']]);
			await on.click([x + 50, y + 50]);
			expect(await tab.evaluate(() => window.control.drawing.selected.length)).toBe(0);
		});

		test('the delete mode saves when the app wants to', async ({on, tab}) => {
			await on.start({edit: {edit: false, remove: false}});
			await tab.evaluate(() => {
				const {L, items, map} = window;
				for (const x of [200, 400, 600]) { items.addLayer(new L.Circle(map.containerPointToLatLng([x, 300]), {radius: 700})); }
				window.mode = new L.EditToolbar.Delete(map, {featureGroup: items});
				window.mode.enable();
			});
			const count = () => tab.evaluate(() => window.items.getLayers().length);
			await on.click([200, 300], [400, 300]);
			expect(await count()).toBe(1);
			expect(await on.events()).toEqual([['deletestart', 'remove']]);
			await tab.evaluate(() => window.mode.revertLayers());
			expect(await count()).toBe(3);
			await on.click([200, 300]);
			await tab.evaluate(() => { window.mode.save(); window.mode.disable(); });
			expect(await on.events()).toEqual([['deleted', '1'], ['deletestop', 'remove']]);
			await on.click([400, 300]);
			expect(await count()).toBe(2);
			await tab.evaluate(() => { window.mode.enable(); window.mode.removeAllLayers(); window.mode.disable(); });
			expect(await on.events()).toEqual([['deletestart', 'remove'], ['deleted', '2'], ['deletestop', 'remove']]);
		});

		test('without editing, a button deletes what people click on', async ({on, tab}) => {
			await on.start({draw: false, edit: {edit: false}});
			await expect(button(tab, 'Select')).toBeHidden();
			await expect(button(tab, 'Delete shape')).toBeDisabled();
			await tab.evaluate(() => {
				const {L, control, items, map} = window;
				items.addLayer(new L.Circle(map.getCenter(), {radius: 700}));
				control.drawing.fire('state');
			});
			await button(tab, 'Delete shape').click();
			await on.click([400, 300]);
			expect(await on.events()).toEqual([['deletestart', 'remove'], ['deleted', '1']]);
			await button(tab, 'Delete shape').click();
			expect(await on.events()).toEqual([['deletestop', 'remove']]);
		});

		test('without deleting, the Delete key only removes points', async ({on, tab}) => {
			await on.start({edit: {remove: false}});
			await expect(button(tab, 'Delete shape')).toHaveCount(0);
			await button(tab, 'Polygon').click();
			await on.click([200, 200], [300, 200], [300, 300], [200, 300]);
			await tab.keyboard.press('Enter');
			const corners = () => tab.evaluate(() => window.items.getLayers().map((layer: any) => layer.getLatLngs()[0].length));
			await tab.keyboard.press('Delete');
			expect(await corners()).toEqual([4]);
			await on.click([200, 200]);
			await tab.keyboard.press('Delete');
			expect(await corners()).toEqual([3]);
		});

		test('a single layer can be editable without a control', async ({on, tab}) => {
			await on.start({draw: false, edit: false});
			await tab.evaluate(() => {
				const {L, control, map} = window, at = (x: number, y: number) => map.containerPointToLatLng([x, y]);
				control.remove();
				window.line = new L.Polyline([at(200, 200), at(300, 200)]);
				window.line.editing.enable(); // before it's on the map
				window.line.addTo(map);
				window.line.on('edit', () => window.log.push(['edit', '']));
			});
			const ends = () => tab.evaluate(() => window.line.getLatLngs().map((p: L.LatLng) => {
				const {x, y} = window.map.latLngToContainerPoint(p);
				return [Math.round(x), Math.round(y)];
			}));
			await on.drag([300, 200], [350, 250]);
			expect(await ends()).toEqual([[200, 200], [350, 250]]);
			expect(once(await on.events()).map(([event]) => event)).toEqual(['editstart', 'edit', 'editvertex', 'edited']);
			expect(await tab.evaluate(() => window.line.editing.enabled())).toBe(true);
			await tab.evaluate(() => window.line.editing.disable());
			await on.drag([350, 250], [400, 300]);
			await tab.evaluate(() => { window.map.setView([41, 29], 13, {animate: false}); });
			expect(await ends()).toEqual([[200, 200], [350, 250]]);
			expect(await tab.evaluate(() => window.map.hasLayer(window.line))).toBe(true);
		});

		test('an app can replace the control after the first shape', async ({on, tab}) => {
			await on.start();
			await tab.evaluate(() => {
				const {L, control, items, map} = window, second = new L.Control.Draw({draw: false, edit: {featureGroup: items}});
				map.on(L.Draw.Event.CREATED, () => { control.remove(); second.addTo(map); });
				map.on(L.Draw.Event.DELETED, () => { if (!items.getLayers().length) { second.remove(); control.addTo(map); } });
			});
			await button(tab, 'Marker').click();
			await on.click([200, 200]);
			await expect(button(tab, 'Marker')).toHaveCount(0);
			await expect(button(tab, 'Delete shape')).toBeEnabled();
			await button(tab, 'Delete shape').click();
			await expect(button(tab, 'Marker')).toBeVisible();
			await expect(tab.locator('.ldk-bar')).toHaveCount(1);
			expect(await on.events()).toEqual([['drawstart', 'marker'], ['created', 'marker'], ['drawstop', 'marker'], ['deleted', '1']]);
		});

		test('two controls share a drawing', async ({on, tab}) => {
			await on.start({edit: false});
			await tab.evaluate(() => {
				const {L, items, map} = window;
				map.addControl(new L.Control.Draw({position: 'topright', draw: false, edit: {featureGroup: items}}));
			});
			await expect(tab.locator('.ldk-toolbar')).toHaveCount(2);
			await expect(tab.locator('.ldk-bar')).toHaveCount(1);
			await button(tab, 'Marker').click();
			await on.click([200, 200]);
			await button(tab, 'Delete shape').click();
			expect(await tab.evaluate(() => window.items.getLayers().length)).toBe(0);
			const problem = await tab.evaluate(() => {
				const {L, map} = window;
				try {
					return `${map.addControl(new L.Control.Draw({edit: {featureGroup: new L.FeatureGroup()}}))}`;
				} catch (e) { return (e as Error).message; }
			});
			expect(problem).toContain('one `edit.featureGroup` at a time');
		});

		test('shows the texts that the app has changed', async ({on, tab}) => {
			await tab.evaluate(() => {
				const {draw, edit} = window.L.drawLocal;
				draw.toolbar.buttons.polyline = 'Linie zeichnen';
				draw.toolbar.finish.text = 'Fertig';
				draw.handlers.polyline.tooltip.start = 'Klicken, um zu beginnen';
				draw.handlers.marker.tooltip.start = '<b>Klicken</b>';
				edit.toolbar.buttons.remove = 'Löschen';
			});
			await on.start();
			await expect(button(tab, 'Löschen')).toBeVisible();
			await expect(button(tab, 'Polygon')).toBeVisible();
			await button(tab, 'Linie zeichnen').click();
			await expect(tab.locator('.ldk-message')).toHaveText('Klicken, um zu beginnen');
			await expect(button(tab, 'Fertig')).toBeVisible();
			await button(tab, 'Marker').click();
			await expect(tab.locator('.ldk-message')).toHaveText('Klicken');
		});

		test('maps can have the control as an option', async ({on, tab}) => {
			await on.start({draw: false, edit: false, map: {drawControl: true}});
			await expect(button(tab, 'Polygon')).toBeVisible();
			await tab.evaluate(() => window.map.remove());
			await expect(tab.locator('.ldk-toolbar')).toHaveCount(0);
		});

		test('measures like leaflet-draw', async ({tab}) => {
			const results = await tab.evaluate(() => {
				const {GeometryUtil: util, LatLng} = window.L;
				return [
					Math.round(util.geodesicArea([new LatLng(0, 0), new LatLng(0, 1), new LatLng(1, 1), new LatLng(1, 0)]) / 1e6),
					util.readableArea(500, true), util.readableArea(25_000, true), util.readableArea(2_500_000, ['km', 'm']),
					util.readableArea(500, false), util.readableArea(25_000, false), util.readableArea(5e6, false),
					util.readableArea(25_000, true, {ha: 0}),
					util.readableDistance(500, true), util.readableDistance(2500, true), util.readableDistance(500, false),
					util.readableDistance(500, false, true), util.readableDistance(1852, false, false, true), util.readableDistance('2000', 'yards')
				];
			});
			expect(results).toEqual([
				12391, '500 m²', '2.50 ha', '2.50 km²', '598 yd²', '6.18 acres', '1.93 mi²', '3 ha', '500 m', '2.50 km', '547 yd', '1640 ft',
				'1.00 nm', '1.24 miles'
			]);
		});

		test('an app\'s own data stays as it is', async ({on, tab}) => {
			await on.start();
			await button(tab, 'Circle').click();
			await on.click([400, 300], [450, 300]);
			await on.drag([400, 300], [420, 300]);
			expect(await tab.evaluate(() => {
				const {id, properties} = (window.items.getLayers()[0] as L.Circle).toGeoJSON() as {id?: unknown; properties: unknown};
				return [id, properties];
			})).toEqual([undefined, {}]);
		});
	});
}
