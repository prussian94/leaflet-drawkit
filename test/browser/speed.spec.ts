import type {LatLng, Polygon} from 'leaflet';
import type {ShapeFeature, ShapeLayer} from '../../src/index.ts';
import {expect, test} from './app.ts';

// The targets from PLAN.md, for script, layout and painting the handles. To see the times, set TIMES=1.
// `draw` is a mouse move while drawing a shape that already has that many corners.
const targets = {start: 16, zoom: 16, drag: 8, draw: 8};
/** Other tests run at the same time, and computers differ. */
const SLACK = 2;

/** A corridor has fewer corners here, because its outline has to be worked out again each time. */
const shapes = [
	{type: 'polygon', count: 5000, label: /^Segment.+Perimeter.+Area.+Position/},
	{type: 'corridor', count: 1000, label: /^Segment.+Length.+Position/}
] as const;

for (const {type, count, label} of shapes) for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test(`editing and drawing a ${type} with ${count} corners is fast`, async ({app}, info) => {
			const result = await app.page.evaluate(([type, count]) => {
				// like a coast: a rough ring, with an edge about every pixel if there are 5,000
				const corners = Array.from({length: count}, (_, i) => {
					const angle = i / count * 2 * Math.PI;
					const radius = 220 + 30 * Math.sin(9 * angle) + 12 * Math.sin(70 * angle) + 3 * Math.sin(900 * angle);
					const {lat, lng} = map.containerPointToLatLng([400 + radius * 1.3 * Math.cos(angle), 300 + radius * Math.sin(angle)]);
					return [lng, lat];
				});
				draw.load({
					type: 'Feature', id: 1, properties: type === 'corridor' ? {shape: {type, width: 50}} : {},
					geometry: type === 'corridor' ? {type: 'LineString', coordinates: corners} : {type: 'Polygon', coordinates: [[...corners, corners[0]]]}
				} as ShapeFeature);
				draw.snap = true; // as in most apps
				const [layer] = draw.shapes.getLayers(), container = map.getContainer();
				const canvas = document.querySelector<HTMLCanvasElement>('.ldk-handles')!;

				/** Makes the browser do the layout and the painting now. */
				const finish = () => {
					void container.offsetHeight;
					canvas.getContext('2d')!.getImageData(0, 0, 1, 1);
				};
				/** The middle one of many times. The first ones are slow, and any of them can be interrupted. */
				const time = (run: (i: number) => void, prepare: () => void = () => {}) => {
					const times = Array.from({length: 61}, (_, i) => {
						prepare();
						finish();
						const start = performance.now();
						run(i);
						finish();
						return performance.now() - start;
					});
					return times.sort((a, b) => a - b)[30];
				};
				// without a movement, it would be a mouse that stands still, and the cross for the arrow keys would stay
				const send = (type: string, x: number, y: number, buttons = 1) => container.dispatchEvent(new PointerEvent(type, {
					clientX: x, clientY: y, movementX: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true, buttons
				}));

				const start = time(() => { draw.select(layer); }, () => { draw.select(null); });
				const elements = map.getPane('drawkit')!.querySelectorAll('*').length;
				const zoom = time(i => { map.setZoom(i % 2 ? 13 : 14, {animate: false}); });
				map.setZoom(13, {animate: false});
				send('pointerdown', 400 + 220 * 1.3, 300); // the first corner
				const drag = time(i => { send('pointermove', 700 + i, 300 + i); });
				send('pointerup', 720, 320);

				draw.start(type);
				const points = type === 'corridor' ? (layer as ShapeLayer<object>).form.points : (layer as Polygon).getLatLngs()[0] as LatLng[];
				(draw.drawing!.form.points as LatLng[]).push(...points);
				const hover = time(i => { send('pointermove', 300 + i, 300 + i, 0); });
				return {
					start, zoom, drag, draw: hover, elements,
					label: document.querySelector('.ldk-label')!.textContent,
					updates: log.filter(([name]) => name === 'update').length
				};
			}, [type, count] as const);
			if (process.env.TIMES) { console.log(info.project.name, leaflet, type, JSON.stringify(result)); }
			for (const [name, target] of Object.entries(targets)) {
				expect(result[name as keyof typeof targets], name).toBeLessThan(target * SLACK);
			}
			expect(result.elements).toBeLessThan(10);
			expect(result.updates).toBe(1); // it really was dragging
			expect(result.label).toMatch(label); // and drawing
		});
	});
}

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('cutting a shape with 5,000 corners and drawing by hand are fast', async ({app}, info) => {
			const result = await app.page.evaluate(() => {
				const {L} = window as any, count = 5000, at = (x: number, y: number) => map.containerPointToLatLng([x, y]);
				const coast = (x: number, y: number) => new L.Polygon(Array.from({length: count}, (_, i) => {
					const angle = i / count * 2 * Math.PI, radius = 150 + 30 * Math.sin(9 * angle) + 9 * Math.sin(70 * angle) + 3 * Math.sin(900 * angle);
					return at(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
				}));
				const one = draw.add(coast(300, 300)), other = draw.add(coast(450, 300)), line = new L.Polyline([at(100, 250), at(700, 350)]);
				const time = (run: () => unknown) => {
					const times = Array.from({length: 11}, () => {
						const start = performance.now();
						run();
						const took = performance.now() - start;
						draw.undo();
						return took;
					});
					return times.sort((a, b) => a - b)[5];
				};
				const cut = time(() => draw.cut(other, [one])), split = time(() => draw.split(line, [one])), merge = time(() => draw.merge([one, other]));

				// a line that goes around and around, with 1,000 points
				draw.freehand = true;
				draw.start('polygon');
				const send = (type: string, i: number) => map.getContainer().dispatchEvent(new PointerEvent(type, {
					clientX: 400 + i / 5 * Math.cos(i / 20), clientY: 300 + i / 5 * Math.sin(i / 20),
					pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true, buttons: 1
				}));
				send('pointerdown', 0);
				const moves = Array.from({length: 1000}, (_, i) => {
					const start = performance.now();
					send('pointermove', i + 1);
					void map.getContainer().offsetHeight;
					return performance.now() - start;
				});
				const start = performance.now();
				send('pointerup', 1000);
				return {cut, split, merge, move: moves.slice(-61).sort((a, b) => a - b)[30], release: performance.now() - start, count: draw.shapes.getLayers().length};
			});
			if (process.env.TIMES) { console.log(info.project.name, leaflet, 'cutting', JSON.stringify(result)); }
			for (const name of ['cut', 'split', 'merge'] as const) { expect(result[name], name).toBeLessThan(150 * SLACK); }
			expect(result.move, 'move').toBeLessThan(8 * SLACK);
			expect(result.release, 'release').toBeLessThan(50 * SLACK);
			expect(result.count).toBe(3);
		});

		test('snapping is fast with 10,000 corners', async ({app}, info) => {
			const result = await app.page.evaluate(() => {
				draw.load({type: 'FeatureCollection', features: Array.from({length: 100}, (_, i) => {
					const ring = Array.from({length: 100}, (_, j) => {
						const angle = j / 50 * Math.PI, radius = j % 2 ? 30 : 25;
						const x = 40 + i % 10 * 80 + radius * Math.cos(angle), y = 30 + Math.floor(i / 10) * 60 + radius * Math.sin(angle);
						const {lat, lng} = map.containerPointToLatLng([x, y]);
						return [lng, lat];
					});
					return {type: 'Feature', properties: {}, geometry: {type: 'Polygon', coordinates: [[...ring, ring[0]]]}} as ShapeFeature;
				})});
				draw.start('line');
				for (const x of [300, 350, 400]) { draw.addPoint(map.containerPointToLatLng([x, 300])); }
				const own = (draw.drawing!.form.points as LatLng[]), lines = [{through: own[2], a: own[1], b: own[2]}];
				let hits = 0;
				const time = (prepare: () => void) => {
					const times = Array.from({length: 201}, (_, i) => {
						const latlng = map.containerPointToLatLng([5 + i * 3.7, 5 + i * 2.9]);
						prepare();
						const start = performance.now();
						const place = draw.snapper.place({latlng, free: false, lock: false, touch: false}, {own, lines});
						const took = performance.now() - start;
						hits += place === latlng ? 0 : 1;
						return took;
					});
					return times.sort((a, b) => a - b)[100];
				};
				draw.snap = true;
				const move = time(() => {}), first = time(() => { draw.snapper.forget(); });
				return {move, first, hits, corners: (draw.snapper as any).targets.count.corners};
			});
			if (process.env.TIMES) { console.log(info.project.name, leaflet, 'snapping', JSON.stringify(result)); }
			expect(result.corners).toBe(10000);
			expect(result.hits).toBeGreaterThan(100); // it did find something
			expect(result.move, 'move').toBeLessThan(4); // that's the target in PLAN.md
			expect(result.first, 'the first move after a change').toBeLessThan(16 * SLACK);
		});
	});
}
