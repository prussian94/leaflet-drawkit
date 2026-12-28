import {everywhere, expect, test} from './app.ts';

/** One feature of every kind that can be edited, with coordinates that survive rounding. */
const features = [
	{type: 'Feature', id: 'a', properties: {name: 'A line'}, geometry: {type: 'LineString', coordinates: [[29, 41], [29.01, 41.01], [29.02, 41]]}},
	{type: 'Feature', id: 7, properties: {}, geometry: {type: 'MultiLineString', coordinates: [[[29, 41], [29.01, 41]], [[29, 41.02], [29.01, 41.02]]]}},
	{type: 'Feature', id: 'b', properties: {}, geometry: {type: 'MultiPoint', coordinates: [[29.06, 41.05], [29.06, 41.06]]}},
	{type: 'Feature', id: 'c', properties: {nested: {deep: [1, 2]}}, geometry: {type: 'Polygon', coordinates: [
		[[29, 41], [29.03, 41], [29.03, 41.03], [29, 41]], [[29.01, 41.005], [29.02, 41.005], [29.02, 41.01], [29.01, 41.005]]
	]}},
	{type: 'Feature', id: 'd', properties: {}, geometry: {type: 'MultiPolygon', coordinates: [
		[[[28.9, 41], [28.91, 41], [28.91, 41.01], [28.9, 41]]], [[[28.95, 41], [28.96, 41], [28.96, 41.01], [28.95, 41]]]
	]}},
	{type: 'Feature', id: 'e', properties: {}, geometry: {type: 'Point', coordinates: [29.05, 41.05]}}
];

everywhere(() => {
	test('loading and saving gives back the same data', async ({app}) => {
		const saved = await app.page.evaluate(all => draw.load({type: 'FeatureCollection', features: all} as any).toGeoJSON(), features);
		expect(saved).toEqual({type: 'FeatureCollection', features});
		expect(await app.events()).toBe('');
		expect(await app.page.evaluate(() => draw.canUndo)).toBe(false);
	});

	test('accepts a list, a single feature or only a geometry, and gives new shapes an id', async ({app}) => {
		const count = (data: unknown) => app.page.evaluate(d => draw.load(d as any).toGeoJSON().features.map(f => f.id), data);
		expect(await count(features)).toEqual(['a', 7, 'b', 'c', 'd', 'e']);
		expect(await count(features[0])).toEqual(['a']);
		const [id] = await count(features[0].geometry);
		expect(id).toMatch(/^[0-9a-z]{10}$/);
	});

	test('data that is not valid changes nothing', async ({app}) => {
		await app.draw('Line', [200, 200], [300, 250]);
		const before = await app.shapes();
		const message = await app.page.evaluate(good => {
			try {
				draw.load([good, {type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: [[1, 2], ['x', null]]}}] as any);
				return 'loaded';
			} catch (error) { return (error as Error).message; }
		}, features[0]);
		expect(message).toBe("Feature 2 of 2 isn't valid GeoJSON.");
		expect(await app.shapes()).toEqual(before);
		expect(await app.page.evaluate(() => draw.canUndo)).toBe(true);
	});

	test('leaves out what it cannot edit, and says so', async ({app}) => {
		const warning = app.page.waitForEvent('console', message => message.type() === 'warning');
		await app.page.evaluate(good => {
			const feature = (geometry: unknown) => ({type: 'Feature', properties: {}, geometry});
			draw.load([good, feature(null), feature({type: 'GeometryCollection', geometries: []}),
				feature({type: 'LineString', coordinates: [[29, 41]]}), feature({type: 'Polygon', coordinates: []})] as any);
		}, features[0]);
		expect((await warning).text()).toBe('leaflet-drawkit left out 4 of 5 features that it can\'t edit.');
		expect(await app.page.evaluate(() => draw.toGeoJSON().features.length)).toBe(1);
	});

	test('events carry the shape as GeoJSON, with the same id and properties throughout', async ({app}) => {
		await app.draw('Marker', [300, 300]);
		await app.page.evaluate(() => { (draw.selected[0] as any).feature.properties.name = 'Home'; });
		await app.drag([300, 285], [350, 285]);
		await app.press('Delete', 'Control+z');
		const events = await app.page.evaluate(() => log.filter(([name]) => /create|update|remove/.test(name)));
		expect(events.map(([name]) => name)).toEqual(['create', 'update', 'remove', 'create']);
		const all = events.map(([, feature]) => feature as {id: string; properties: unknown; geometry: {coordinates: number[]}});
		expect(new Set(all.map(f => f.id)).size).toBe(1);
		expect(all.map(f => f.properties)).toEqual([{}, {name: 'Home'}, {name: 'Home'}, {name: 'Home'}]);
		expect(all[3].geometry).toEqual(all[1].geometry);
		expect(all[1].geometry).not.toEqual(all[0].geometry);
	});

	test('add takes layers and features, and can be undone', async ({app}) => {
		const result = await app.page.evaluate(feature => {
			const own = new (window as any).L.Polyline([[41, 29], [41.01, 29.01]], {color: 'red'});
			draw.add(own);
			draw.add(feature as any);
			const count = () => draw.shapes.getLayers().length;
			const counts = [count(), draw.undo() && count(), draw.undo() && count(), draw.redo() && count()];
			return {counts, same: draw.shapes.hasLayer(own), found: draw.get(own.feature.id) === own};
		}, features[2]);
		expect(result).toEqual({counts: [2, 1, 0, 1], same: true, found: true});
	});

	test('add refuses layers that it cannot edit', async ({app}) => {
		const message = await app.page.evaluate(() => {
			try {
				draw.add(new (window as any).L.LayerGroup());
				return '';
			} catch (error) { return (error as Error).message; }
		});
		expect(message).toBe('This can\'t be edited. It has to be one of these shapes: ' +
			'line, polygon, rectangle, circle, ellipse, arc, sector, arrow, corridor, orbit, marker, circleMarker, multiPoint, text.');
	});

	test('clearing can be undone in one step', async ({app}) => {
		await app.page.evaluate(all => { draw.load(all as any); draw.clear(); }, features);
		expect(await app.shapes()).toEqual([]);
		expect(await app.events()).toBe('remove remove remove remove remove remove');
		await app.press('Control+z'); // works although nobody has touched the map yet
		const back = await app.page.evaluate(() => draw.toGeoJSON().features);
		expect(back).toEqual(features);
	});

	test('heights stay when a shape is moved', async ({app}) => {
		await app.page.evaluate(() => {
			const at = (x: number, y: number, height: number) => {
				const {lat, lng} = map.containerPointToLatLng([x, y]);
				return [lng, lat, height];
			};
			draw.load({type: 'LineString', coordinates: [at(200, 200, 10), at(400, 300, 20), at(600, 200, 30)]});
			draw.select(draw.shapes.getLayers()[0]);
		});
		await app.drag([400, 300], [400, 400]); // a corner
		await app.drag([450, 350], [470, 350]); // the whole line
		const heights = await app.page.evaluate(() => (draw.toGeoJSON().features[0].geometry as any).coordinates.map((c: number[]) => c[2]));
		expect(heights).toEqual([10, 20, 30]);
	});

	test('new shapes get the options for their type', async ({app}) => {
		const colors = await app.page.evaluate((line: any) => {
			draw.destroy();
			const other = new Drawkit.Draw(map, {shapeOptions: {line: {color: 'red', weight: 9}}});
			other.load(line);
			other.start('line', {color: 'green'});
			let drawn: any;
			map.eachLayer((layer: any) => { if (layer.getLatLngs && !other.shapes.hasLayer(layer)) { drawn = layer; } });
			const {color, weight} = drawn.options;
			return [(other.shapes.getLayers()[0].options as any).color, color, weight];
		}, features[0]);
		expect(colors).toEqual(['red', 'green', 9]);
	});
});
