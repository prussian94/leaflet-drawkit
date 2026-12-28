import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {expect, test, watch} from './app.ts';

// The finished package in dist/, used the way that pages without a build step do. This page doesn't say which character
// set it uses, so browsers don't expect scripts to be UTF-8.

const page = (scripts: string) => `<!doctype html>
	<link rel="stylesheet" href="/node_modules/leaflet/dist/leaflet.css">
	<link rel="stylesheet" href="/dist/style.css">
	<body style="margin: 0">
	<div id="map" style="width: 800px; height: 600px"></div>
	<script>
		function start(L, {Draw, DrawToolbar}) {
			const map = new L.Map('map', {center: [41, 29], zoom: 13, renderer: new L.SVG()});
			const draw = new Draw(map);
			new DrawToolbar(draw).addTo(map);
			Object.assign(window, {map, draw, version: L.version});
		}
	</script>
	${scripts}`;

for (const [version, script, module] of [
	['1.9', 'leaflet/dist/leaflet.js', 'leaflet/dist/leaflet-src.esm.js'],
	['2.0', 'leaflet-v2/dist/leaflet-global.js', 'leaflet-v2/dist/leaflet.js']
]) {
	const ways = {
		'script tags': `<script src="/node_modules/${script}"></script>
			<script src="/dist/leaflet-drawkit.global.js"></script>
			<script>start(L, Drawkit);</script>`,
		'modules': `<script type="importmap">
				{"imports": {"leaflet": "/node_modules/${module}", "leaflet-drawkit": "/dist/leaflet-drawkit.js"}}
			</script>
			<script type="module">
				import * as L from 'leaflet';
				import * as Drawkit from 'leaflet-drawkit';
				start(L, Drawkit);
			</script>`
	};
	for (const [way, html] of Object.entries(ways)) {
		test(`the package works with Leaflet ${version} and ${way}`, async ({page: tab}) => {
			const errors = watch(tab);
			await tab.route('http://package.test/**', route => {
				const {pathname} = new URL(route.request().url());
				return pathname === '/' ?
					route.fulfill({contentType: 'text/html', body: page(html)}) :
					route.fulfill({path: resolve(`.${pathname}`)});
			});
			await tab.goto('http://package.test/');
			await tab.getByRole('button', {name: 'Polygon'}).click();
			await tab.mouse.click(300, 300);
			await tab.mouse.click(400, 200);
			await tab.mouse.click(400, 400);
			await tab.getByRole('button', {name: 'Finish'}).click();
			expect(await tab.evaluate('[version, draw.toGeoJSON().features.map(f => f.geometry.type)]'))
				.toEqual([expect.stringMatching(version), ['Polygon']]);
			await expect(tab.locator('.ldk-bar')).toContainText(/Area [\d.,]+ km²/);
			expect(errors).toEqual([]);
		});
	}
}

test('the package is small', () => {
	const size = (file: string) => gzipSync(readFileSync(file)).length;
	// the module has the same code, but an app's own build has to minify it
	expect(size('dist/leaflet-drawkit.global.js') + size('dist/style.css')).toBeLessThan(51_000);
});
