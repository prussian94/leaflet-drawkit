import * as L from 'leaflet';
import {Draw, DrawToolbar} from '../src/index.ts';
import '../src/style.css';
import {startPanel} from './panel.ts';
import {settings} from './settings.ts';

const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
const write = (key: string, value: unknown) => { localStorage.setItem(key, JSON.stringify(value)); };

const map = new L.Map('map', {
	...read('drawkit-view') ?? {center: [41.015, 28.985], zoom: 13},
	renderer: settings.renderer === 'canvas' ? new L.Canvas() : new L.SVG()
});
new L.TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
	maxZoom: 19,
	attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(map);

// This is all it takes to draw on a map.
const draw = new Draw(map);
new DrawToolbar(draw).addTo(map);

// Keep the drawing and the view for the next visit.
const saved = read('drawkit-drawing');
if (saved) { draw.load(saved); }
const save = () => { write('drawkit-drawing', draw.toGeoJSON()); };
draw.on('create', save);
draw.on('update', save);
draw.on('remove', save);
map.on('moveend', () => { write('drawkit-view', {center: map.getCenter(), zoom: map.getZoom()}); });

startPanel(map, draw, save);

// to try things in the browser's console
Object.assign(window, {map, draw});
