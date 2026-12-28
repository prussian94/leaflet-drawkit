import * as L from 'leaflet';
import * as Drawkit from '../../src/index.ts';
import '../../src/style.css';

const {Draw, DrawToolbar} = Drawkit, query = new URLSearchParams(location.search);

const map = new L.Map('map', {
	center: [41, 29],
	zoom: 13,
	renderer: query.get('renderer') === 'canvas' ? new L.Canvas() : new L.SVG(),
	// without these, tests would have to wait until the map stops moving
	inertia: false,
	zoomAnimation: query.has('animate')
});
const draw = new Draw(map, {snap: query.has('snap')}); // most tests are about exact places
const buttons = new DrawToolbar(draw).addTo(map);

/** Every event that fired: its name, and what it was about. */
const log: [string, unknown][] = [];
for (const type of ['create', 'update', 'remove', 'change'] as const) {
	draw.on(type, e => { log.push([type, e.feature]); });
}
draw.on('select', e => { log.push(['select', e.layers.length]); });
draw.on('tool', e => { log.push(['tool', e.tool]); });

Object.assign(window, {Drawkit, map, draw, buttons, log, ready: true});
