import {test as base, expect, type Locator, type Page} from '@playwright/test';
import type {Control, Map as LeafletMap} from 'leaflet';
import type * as Library from '../../src/index.ts';
import type {Draw, DrawOptions, DrawToolbarOptions, Measurements, ShapeFeature} from '../../src/index.ts';

/** What the test page puts on its window. */
declare global {
	const Drawkit: typeof Library;
	const map: LeafletMap;
	const draw: Draw;
	const log: [string, unknown][];
	const buttons: Control;
}

export interface Setup {
	leaflet: '1' | '2';
	renderer: 'svg' | 'canvas';
	/** Pretend to be a device with a touch screen. */
	touch: boolean;
	/** Zoom with an animation, like maps normally do. */
	animate: boolean;
}

/** A place on the map in pixels. The map is 800 by 600 and starts in the corner of the page. */
export type XY = [number, number];

/** How many meters a pixel is in the middle of the map. */
export const PIXEL = 14.406;

type ToolName = 'Line' | 'Polygon' | 'Rectangle' | 'Circle' | 'Ellipse' | 'Arc' | 'Sector' | 'Arrow' | 'Corridor' | 'Orbit' |
	'Marker' | 'Dot' | 'Marker group' | 'Text' | 'Cut out' | 'Split' | 'Merge';

/** Tools that go on until people press Enter, and how often: a corridor also asks for its width. */
const ENTER: {[name in ToolName]?: number} = {
	Line: 1, Polygon: 1, 'Marker group': 1, Arrow: 2, Corridor: 2, Orbit: 2, 'Cut out': 1, Split: 1, Merge: 1
};

/** The page with the map, and what a person would do there. */
export class App {
	constructor(readonly page: Page) {}

	/** One of our buttons. Leaflet's markers count as buttons too, and they're all called "Marker". */
	button(name: string | RegExp): Locator {
		return this.page.getByRole('button', {name, exact: true}).and(this.page.locator('button'));
	}

	async click(...places: XY[]): Promise<void> {
		for (const [x, y] of places) { await this.page.mouse.click(x, y); }
	}

	async drag([x, y]: XY, ...to: XY[]): Promise<void> {
		await this.page.mouse.move(x, y);
		await this.page.mouse.down();
		for (const [tx, ty] of to) { await this.page.mouse.move(tx, ty, {steps: 4}); }
		await this.page.mouse.up();
	}

	press(...keys: string[]): Promise<void> {
		return keys.reduce((before, key) => before.then(() => this.page.keyboard.press(key)), Promise.resolve());
	}

	async tap(...places: XY[]): Promise<void> {
		for (const [x, y] of places) { await this.page.touchscreen.tap(x, y); }
	}

	/**
	 * Moves a finger over the screen. Only Chromium can do this for real. In the other browsers, a script makes the
	 * pointer events, so there it only shows what our own code does and not what the browser would do with the touch.
	 */
	async swipe(...path: XY[]): Promise<void> {
		const steps = path.flatMap(([x, y], i): XY[] => {
			if (!i) { return [[x, y]]; }
			const [px, py] = path[i - 1];
			return [1, 2, 3, 4].map(n => [px + (x - px) * n / 4, py + (y - py) * n / 4]);
		});
		if (this.page.context().browser()?.browserType().name() === 'chromium') {
			await this.fingers(steps.map(step => [step]));
			return;
		}
		await this.page.evaluate(places => {
			const target = document.elementFromPoint(...places[0])!; // a finger keeps the element it started on
			const send = (type: string, [x, y]: [number, number]) => target.dispatchEvent(new PointerEvent(type, {
				clientX: x, clientY: y, pointerId: 99, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true,
				button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1
			}));
			send('pointerdown', places[0]);
			for (const place of places.slice(1)) { send('pointermove', place); }
			send('pointerup', places[places.length - 1]);
		}, steps);
	}

	/**
	 * Moves several fingers at once, in Chromium. Each step has the places of all fingers. They stop before they lift,
	 * because the browser takes a fast swipe for a fling and then ignores the next tap.
	 */
	async fingers(steps: XY[][]): Promise<void> {
		const client = await this.page.context().newCDPSession(this.page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', places: XY[]) => client.send('Input.dispatchTouchEvent', {
			type, touchPoints: places.map(([x, y], id) => ({x, y, id}))
		});
		await touch('touchStart', steps[0]);
		for (const step of steps.slice(1)) {
			await touch('touchMove', step);
			await this.page.waitForTimeout(16);
		}
		await this.page.waitForTimeout(100);
		await touch('touchMove', steps[steps.length - 1]);
		await touch('touchEnd', []);
		await client.detach();
	}

	/** Replaces the drawing and the toolbar with new ones that have these options. */
	async restart(options: DrawOptions, toolbar: DrawToolbarOptions = {}): Promise<void> {
		await this.page.evaluate(([options, toolbar]: any) => {
			buttons.remove();
			draw.destroy();
			const again = new Drawkit.Draw(map, {snap: false, ...options});
			Object.assign(window, {draw: again, buttons: new Drawkit.DrawToolbar(again, toolbar).addTo(map)});
		}, [options, toolbar]);
	}

	/** Puts a flat map over the other one, such as a floor plan. One pixel is one unit, and [0, 0] is at the bottom left. */
	async flatten(): Promise<void> {
		await this.page.evaluate(() => {
			buttons.remove();
			map.remove();
			const {L} = window as any, div = document.createElement('div');
			div.style.cssText = 'position: fixed; top: 0; left: 0; width: 800px; height: 600px';
			document.body.append(div);
			const plan = new L.Map(div, {crs: L.SimpleCRS ?? L.CRS.Simple, center: [300, 400], zoom: 0});
			const its = new Drawkit.Draw(plan, {snap: draw.snap});
			Object.assign(window, {map: plan, draw: its, buttons: new Drawkit.DrawToolbar(its).addTo(plan)});
		});
	}

	/** Draws with the toolbar and the mouse. */
	async draw(tool: ToolName, ...places: XY[]): Promise<void> {
		await this.button(tool).click();
		await this.click(...places);
		for (let i = 0; i < (ENTER[tool] ?? 0); i++) { await this.press('Enter'); }
	}

	/** The points of each shape in pixels, and `null` between the parts of shapes that have several. */
	shapes(): Promise<(XY | null)[][]> {
		return this.page.evaluate(() => draw.toGeoJSON().features.map(({geometry}) => {
			const pixels = (c: any): [number, number] => {
				const {x, y} = map.latLngToContainerPoint([c[1], c[0]]);
				return [Math.round(x) + 0, Math.round(y) + 0];
			};
			const {type, coordinates} = geometry as {type: string; coordinates: any};
			if (type === 'Point') { return [pixels(coordinates)]; }
			if (type === 'LineString' || type === 'MultiPoint') { return coordinates.map(pixels); }
			const rings: any[] = type === 'MultiPolygon' ? coordinates.flat() : coordinates;
			const open = (ring: any[]) => type.endsWith('Polygon') ? ring.slice(0, -1) : ring;
			return rings.flatMap((ring, i) => [...i ? [null] : [], ...open(ring).map(pixels)]);
		}));
	}

	/** What each shape says besides its points: its type and its sizes. */
	saved(): Promise<any[]> {
		return this.page.evaluate(() => draw.toGeoJSON().features.map(({properties}) => properties.shape));
	}

	/** The measurements of the first shape. */
	size(): Promise<Measurements> {
		return this.page.evaluate(() => draw.measure(draw.shapes.getLayers()[0]));
	}

	/** Whether the handle of a corner is painted at a place. */
	hasHandle([x, y]: XY): Promise<boolean> {
		return this.page.evaluate(([x, y]) => {
			const canvas = document.querySelector<HTMLCanvasElement>('.ldk-handles')!, scale = canvas.width / 800;
			return !canvas.hidden && canvas.getContext('2d')!.getImageData(x * scale, y * scale, 1, 1).data[3] === 255;
		}, [x, y]);
	}

	/** The measurements next to the pointer, or why it can't go there. Nothing if the label is hidden. */
	label(): Promise<string[]> { return this.rows('.ldk-label'); }

	/** The measurements in the bar at the bottom. */
	bar(): Promise<string[]> { return this.rows('.ldk-bar'); }

	private rows(where: string): Promise<string[]> {
		return this.page.evaluate(selector => [...document.querySelectorAll(`${selector}:not([hidden]) :is(.ldk-row, .ldk-problem)`)]
			.map(row => [...row.childNodes].flatMap(part => part instanceof Element ? [...part.childNodes] : [part])
				.map(part => part instanceof HTMLInputElement ? part.value : part.textContent).join('')), where);
	}

	/** What unfinished drawings have left on the map. */
	drafts(): Promise<number> {
		const ours = '.ldk-handles, .ldk-handle, .ldk-picker, .ldk-snap, .ldk-guide'; // these are always there
		return this.page.evaluate(ours => map.getPane('drawkit')!.querySelectorAll(`:scope > :not(${ours})`).length, ours);
	}

	/** The names of the events so far, without the many `change` events. */
	events(): Promise<string> {
		return this.page.evaluate(() => log.map(([name]) => name).filter(name => name !== 'change').join(' '));
	}

	/** How many shapes are selected. */
	selected(): Promise<number> {
		return this.page.evaluate(() => draw.selected.length);
	}

	/** Loads shapes given in pixels. What GeoJSON has no place for goes in `shape`. */
	async load(...shapes: {type: string; points: any; shape?: {type: string; [size: string]: unknown}}[]): Promise<void> {
		await this.page.evaluate(all => {
			const coordinates = (points: any): any => {
				if (typeof points[0] !== 'number') { return points.map(coordinates); }
				const {lat, lng} = map.containerPointToLatLng(points);
				return [lng, lat];
			};
			draw.load(all.map(({type, points, shape}, i) => ({
				type: 'Feature', id: i + 1, properties: {name: `Shape ${i + 1}`, ...shape && {shape}},
				geometry: {type, coordinates: coordinates(points)}
			}) as ShapeFeature));
			log.length = 0;
		}, shapes);
	}
}

/** Collects the errors that a page has from now on. */
export function watch(page: Page): string[] {
	const errors: string[] = [];
	page.on('pageerror', error => { errors.push(error.stack ?? error.message); });
	page.on('console', message => { if (message.type() === 'error') { errors.push(message.text()); } });
	return errors;
}

/** Opening a window is slow, so the tests of one worker share theirs. Loading the page again resets everything on it. */
interface Shared {
	window: {page: Page; touch: boolean; errors: string[]} | null;
}

export const test = base.extend<Setup & {app: App}, {shared: Shared}>({
	leaflet: ['2', {option: true}],
	renderer: ['svg', {option: true}],
	touch: [false, {option: true}],
	animate: [false, {option: true}],
	shared: [async ({}, use) => {
		const shared: Shared = {window: null};
		await use(shared);
		await shared.window?.page.close();
	}, {scope: 'worker'}],
	app: async ({browser, shared, leaflet, renderer, touch, animate}, use, info) => {
		if (shared.window?.touch !== touch) {
			await shared.window?.page.close();
			const {baseURL, viewport} = info.project.use;
			const page = await browser.newPage({baseURL, viewport, hasTouch: touch});
			shared.window = {page, touch, errors: watch(page)};
		}
		const {page, errors} = shared.window;
		errors.length = 0;

		await page.mouse.move(990, 630); // away from the map
		await page.goto(`/?leaflet=${leaflet}&renderer=${renderer}${animate ? '&animate' : ''}`);
		await page.waitForFunction('window.ready');
		await use(new App(page));

		if (info.status !== info.expectedStatus) { // a button may still be down, for example
			await page.close();
			shared.window = null;
		}
		expect(errors, 'errors on the page').toEqual([]);
	}
});

/** Runs tests with both versions of Leaflet, and with shapes drawn as SVG and on a canvas. */
export function everywhere(tests: () => void): void {
	for (const leaflet of ['1', '2'] as const) {
		for (const renderer of ['svg', 'canvas'] as const) {
			test.describe(`Leaflet ${leaflet}, ${renderer}`, () => {
				test.use({leaflet, renderer});
				tests();
			});
		}
	}
}

export {expect};
