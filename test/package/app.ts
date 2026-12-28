// An app that uses the finished package. It only has to compile, with the types of both Leaflet versions.
import * as L from 'leaflet';
import {
	Arc, Arrow, Corridor, defineShape, Draw, DrawToolbar, Ellipse, MultiPoint, Orbit, Sector, TextLabel, type FieldDefinition,
	type Ground, type HandleDefinition, type MeasurementName, type Measurements, type Rules, type ShapeCollection, type ShapeEvent,
	type ShapeChange, type ShapeFeature, type ShapeForm, type ShapeName, type ShapeOptions, type Text, type TextStyle, type ToolbarAction,
	type Units
} from 'leaflet-drawkit';
import 'leaflet-drawkit/style.css';

// A new kind of shape, like in the README

type Star = {radius: number; tips: number; rotation: number};

declare module 'leaflet-drawkit' {
	interface ShapeOptions {
		star?: L.PolylineOptions & Partial<Star>;
	}
}

const tipOf = ({points: [center], radius, rotation}: ShapeForm<Star>, ground: Ground): L.LatLng =>
	ground.destination(center, radius, rotation);
const tip: HandleDefinition<Star> = {
	name: 'Tip',
	hint: 'Drag the tip outward',
	sets: ['radius', 'rotation'],
	at: tipOf,
	pull: ({points: [center]}, to, ground, {lock}) =>
		({radius: ground.distance(center, to), rotation: lock ? 0 : ground.bearing(center, to)})
};
const tips: FieldDefinition<Star> = {
	name: 'Tips', get: ({tips}) => tips, set: (_, tips) => Number.isInteger(tips) && tips > 1 ? {tips} : undefined
};
const Star = defineShape({
	type: 'star',
	label: 'Star',
	icon: '<path d="m12 3 3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z"/>',
	sizes: {radius: 1000, tips: 5, rotation: 0},
	style: {color: 'gold'},
	outline: ({points: [center], radius, rotation, tips}, ground) => Array.from({length: 2 * tips}, (_, i) =>
		ground.destination(center, i % 2 ? radius / 2 : radius, rotation + i * 180 / tips)),
	handles: [tip],
	fields: ['radius', tips, 'rotation'],
	measure: ({radius}, _, outline) => ({radius, ...outline()})
});
defineShape({
	type: 'broken',
	sizes: {height: 5},
	// @ts-expect-error it has no size with this name
	outline: ({width}) => [width]
});

defineShape({
	type: 'broken too',
	sizes: {height: 5},
	outline: ({points}) => [...points],
	// @ts-expect-error it has no size with this name
	fields: ['width']
});

const map = new L.Map('map', {center: [41, 29], zoom: 13});
const text: Partial<Text> = {line: 'Linie', polygon: 'Fläche'};
const measurements: MeasurementName[] = ['segment', 'area', 'angle', 'direction'];
const rules: Rules = {allowSelfIntersection: false, maxPoints: 10};
const textStyle: TextStyle = {color: 'red', fontSize: '20px'};
const shapeOptions: ShapeOptions = {
	line: {color: 'red', ...rules}, polygon: rules, circleMarker: {radius: 4}, marker: {icon: new L.DivIcon({className: 'pin'})},
	corridor: {width: 500, ...rules}, sector: {outerRadius: 100, fillOpacity: 1}, text: textStyle, multiPoint: {title: 'Stop'}, rectangle: {width: 500}, star: {tips: 7}
};
const draw = new Draw(map, {
	text, measurements, shapeOptions, units: 'imperial', historyLimit: 50, repeat: ['marker'], selectedStyle: {dashArray: '6 6'},
	snap: true, snapTo: [new L.GeoJSON()]
});
const tools: ShapeName[] = ['line', 'rectangle', 'circleMarker', 'star'], actions: ToolbarAction[] = ['undo', 'clear', 'snap'];
const toolbar = new DrawToolbar(draw, {position: 'topright', tools, actions}).addTo(map);

const save = (feature: ShapeFeature) => { localStorage.setItem(`${feature.id}`, JSON.stringify(feature)); };
draw.on('create', e => save(e.feature));
draw.on('update', ({feature, layer}: ShapeEvent) => {
	save(feature);
	layer.bindPopup(feature.properties.name ?? feature.geometry.type);
});
draw.once('remove', e => localStorage.removeItem(`${e.feature.id}`));
draw.on('select', e => { const first: L.Layer | undefined = e.layers[0]; first?.closePopup(); });
draw.on({tool: ({tool}) => { document.title = tool ?? 'Map'; }});
draw.on('point', ({shape, points}) => { document.title = `${shape} ${points[0]?.lat}`; });
// @ts-expect-error there's no such event
draw.on('created', () => {});

draw.start('line', {weight: 5, maxPoints: 2}).finish().stop();
draw.start('rectangle').addPoint(new L.LatLng(41, 29)).addPoint(new L.LatLng(41.1, 29.1));
// @ts-expect-error there's no such shape
draw.start('hexagon');
// @ts-expect-error a circle has no points to count
draw.start('circle', {maxPoints: 5});
draw.start('corridor', {width: 500}).start('text', {text: 'Exit'}).start('sector', {innerRadius: 0, end: 90}).start('orbit', rules).start('star', {tips: 6});
// @ts-expect-error a corridor has no radius
draw.start('corridor', {radius: 5});
draw.shapeOptions = {...draw.shapeOptions, circle: {weight: 2}};
draw.selectedStyle = null;
draw.repeat = true;
draw.editable = !draw.editable;
draw.snap = !draw.snap;
draw.snapTo = [...draw.snapTo, new L.Marker([41, 29])];
const marker = draw.add(new L.Marker([41, 29]));
draw.add({type: 'Feature', properties: {}, geometry: {type: 'Point', coordinates: [29, 41]}});

const corridor = new Corridor([[41, 29], [41.1, 29.1]], {width: 500, color: 'green'}).addTo(map);
corridor.setForm({width: 2 * corridor.form.width}).setStyle({weight: 1}).bindPopup('Corridor');
corridor.setForm({points: [[41, 29], new L.LatLng(41.1, 29.2)]});
// @ts-expect-error a corridor has no radius
corridor.setForm({radius: 5});
draw.add(corridor);
draw.add(new Arrow([[41, 29], [41.1, 29.1]]));
draw.add(new Orbit([[41, 29], [41.1, 29.1]], {width: 1000}));
draw.add(new Ellipse([41, 29], {radiusX: 500, radiusY: 800, rotation: 45}));
draw.add(new Arc({lat: 41, lng: 29}, {radiusX: 500, radiusY: 800, start: 0, end: 90}));
draw.add(new Sector(new L.LatLng(41, 29), {innerRadius: 200, outerRadius: 500, start: 350, end: 10}));
draw.add(new MultiPoint([[41, 29], [41.1, 29.1]], {title: 'Stop'}));
draw.add(new Star([41, 29], {radius: 500}));
const gate: TextLabel = new TextLabel([41, 29], {text: 'Gate 5', rotation: 90, opacity: 0.5, ...textStyle});
draw.add(gate.setForm({text: 'Gate 6'}).bindTooltip('Hi'));
const widthOf = (layer: L.Layer): number => layer instanceof Corridor || layer instanceof Arrow ? layer.form.width : 0;
document.title = `${gate.form.text} ${draw.shapes.getLayers().map(widthOf)}`;

const change: ShapeChange = {width: 500, height: 200, rotation: 30};
draw.update(marker, {points: [41, 29]}).update(gate, {text: 'Gate 7', points: new L.LatLng(41, 29)}).update(corridor, change);
draw.update(corridor, {points: [[41, 29], {lat: 41.1, lng: 29.1}]}).update(marker, {points: [[[41, 29], [42, 29], [42, 30]]]});
// @ts-expect-error these aren't points
draw.update(marker, {points: 'here'});

draw.select(marker).remove().undo().redo().select(null).clear();
document.title = `${draw.tool} ${draw.selected.length} ${draw.canUndo} ${draw.canRedo} ${draw.canFinish}`;

const units: Partial<Units> = {
	length: meters => `${meters} m`, angle: degrees => `${degrees}°`, position: ({lat, lng}) => `${lat} ${lng}`
};
draw.units = draw.units === 'imperial' ? 'nautical' : units;
const {length = 0, area, position, radius, radiusX, radiusY, width, height, rotation, angle, direction = []}: Measurements =
	draw.measure(marker);
document.title = [length, area, radius, radiusX, radiusY, width, height, rotation, angle, ...direction]
	.map(n => n?.toFixed()).join() + position?.lat;
// @ts-expect-error there are no such units
draw.units = 'miles';

const data: ShapeCollection = draw.toGeoJSON();
localStorage.setItem('for others', JSON.stringify(draw.toGeoJSON({outline: true})));
new L.GeoJSON(data).addTo(map);
draw.load(data).load(JSON.parse(localStorage.getItem('drawing') ?? '[]'));
map.fitBounds(draw.shapes.getBounds());
draw.get(data.features[0].id)?.remove();
const ids: (string | number)[] = data.features.map(({id}) => id);
document.title = ids.join();

toolbar.remove();
draw.destroy();
