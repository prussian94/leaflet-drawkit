import type {Map as LeafletMap} from 'leaflet';
import type {Draw, ShapeData} from '../src/index.ts';
import {keep, settings, type Settings} from './settings.ts';

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The panel at the side: settings, the drawing as GeoJSON, and the events as they fire. */
export function startPanel(map: LeafletMap, draw: Draw, save: () => void): void {
	const panel = get('panel'), toggle = get('toggle'), data = get('data'), events = get('events'), message = get('message');

	const text = () => JSON.stringify(draw.toGeoJSON(), null, 2);
	const show = () => { if (!panel.hidden) { data.textContent = text(); } };
	const say = (words: string) => { message.textContent = words; };

	toggle.addEventListener('click', () => {
		panel.hidden = !panel.hidden;
		toggle.setAttribute('aria-expanded', `${!panel.hidden}`);
		toggle.textContent = panel.hidden ? 'Data' : 'Close';
		show();
		map.invalidateSize({pan: false});
	});

	// Settings. Another Leaflet version or renderer needs a new page.
	const form = get<HTMLFormElement>('settings');
	for (const [name, value] of Object.entries(settings)) { (form.elements.namedItem(name) as RadioNodeList).value = value; }
	const apply = ({crossing, repeat, snap, theme, units}: Settings) => {
		document.documentElement.style.colorScheme = theme;
		draw.units = units;
		draw.repeat = repeat === 'yes';
		draw.snap = snap === 'yes';
		const rules = {allowSelfIntersection: crossing === 'yes'};
		draw.shapeOptions = {line: rules, polygon: rules, arrow: rules, corridor: rules, orbit: rules}; // for new shapes
		for (const {options} of draw.shapes.getLayers()) { Object.assign(options, rules); }
	};
	apply(settings);
	form.addEventListener('change', () => {
		const chosen = Object.fromEntries(new FormData(form)) as unknown as Settings;
		keep(chosen);
		apply(chosen);
		if (chosen.leaflet !== settings.leaflet || chosen.renderer !== settings.renderer) {
			location.search = `?leaflet=${chosen.leaflet}&renderer=${chosen.renderer}`;
		}
	});

	// Data
	get('copy').addEventListener('click', async () => {
		try {
			await navigator.clipboard.writeText(text());
			say('Copied.');
		} catch { // browsers only allow it on HTTPS and on this computer, but not on a phone that opens the page over Wi-Fi
			getSelection()?.selectAllChildren(data);
			say('The text is selected. Copy it from there.');
		}
	});
	get('download').addEventListener('click', () => {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text()], {type: 'application/geo+json'}));
		link.download = 'drawing.geojson';
		link.click();
		URL.revokeObjectURL(link.href);
	});
	const file = get<HTMLInputElement>('file');
	get('open').addEventListener('click', () => { file.click(); });
	file.addEventListener('change', async () => {
		const [chosen] = file.files ?? [];
		if (!chosen) { return; }
		try {
			draw.load(JSON.parse(await chosen.text()) as ShapeData);
			save();
			show();
			const bounds = draw.shapes.getBounds();
			if (bounds.isValid()) { map.fitBounds(bounds, {maxZoom: 16}); }
			say(`Opened ${chosen.name}.`);
		} catch (error) {
			say(`Couldn't open ${chosen.name}: ${(error as Error).message}`);
		}
		file.value = ''; // so that the same file can be opened again
	});
	get('clear').addEventListener('click', () => { draw.clear(); });

	// Events
	let last = '', times = 0;
	const add = (name: string, detail: string) => {
		const line = `${name} ${detail}`;
		times = line === last ? times + 1 : 1;
		last = line;
		if (times > 1) { events.firstElementChild?.remove(); }
		const item = document.createElement('li');
		item.textContent = times > 1 ? `${line} ×${times}` : line;
		events.prepend(item);
		while (events.childElementCount > 50) { events.lastElementChild?.remove(); }
	};
	for (const name of ['create', 'update', 'remove', 'change'] as const) {
		draw.on(name, e => {
			add(name, `${e.shape} ${e.feature.id}`);
			show();
		});
	}
	draw.on('point', e => { add('point', `${e.shape} ${e.points.length}`); });
	draw.on('select', e => { add('select', e.layers.length ? `${e.layers.length} shape` : 'nothing'); });
	draw.on('tool', e => { add('tool', e.tool ?? 'none'); });
}
