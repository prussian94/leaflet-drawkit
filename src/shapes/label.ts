import * as L from 'leaflet';
import type {LatLng, LatLngExpression, MarkerOptions} from 'leaflet';
import type {Feature, Point} from 'geojson';
import {inSteps, RADIANS, turned} from '../geo/angle.ts';
import {cornersOf, pointOf} from '../geo/box.ts';
import {roundSizes, type Form} from '../geo/points.ts';
import {marker} from './marker.ts';
import {above, shiftPoints, type ShapeType} from './shape.ts';

/** How far around a text its box is, in pixels. */
const MARGIN = 3;
/** Popups open above a text and not on it. That's half the height of a line. */
const POPUP: [number, number] = [0, -14];

/** How a text looks. These are CSS values, such as `'20px'`. */
export interface TextStyle {
	color?: string;
	backgroundColor?: string;
	fontSize?: string;
	fontFamily?: string;
}

export interface TextLabelOptions extends MarkerOptions, TextStyle {
	text?: string;
	/** How far it's turned: degrees clockwise. */
	rotation?: number;
}

export interface TextForm {
	readonly points: readonly LatLng[];
	readonly text: string;
	readonly rotation: number;
}

/** A text on the map. It's a Leaflet marker, and its place is in the middle of the text. */
export class TextLabel extends L.Marker {
	/** The element with the text. It's inside of the marker's own element, which has no size. @internal */
	readonly words: HTMLElement;
	private text: string;
	private rotation: number;

	constructor(
		latlng: LatLngExpression,
		{text = '', rotation = 0, color = '', backgroundColor = '', fontSize = '', fontFamily = '', ...options}: TextLabelOptions = {}
	) {
		const words = document.createElement('div');
		super(latlng, {...options, icon: new L.DivIcon({className: 'ldk-text', iconSize: [0, 0], popupAnchor: POPUP, html: words})});
		words.className = 'ldk-words';
		words.dir = 'auto';
		Object.assign(words.style, {color, backgroundColor, fontSize, fontFamily});
		this.words = words;
		this.text = text;
		this.rotation = rotation;
		words.textContent = text; // never as HTML, because a text can come from someone else
		this.turn();
	}

	/** Its place, its text and how far it's turned. */
	get form(): TextForm { return {points: [this.getLatLng()], text: this.text, rotation: this.rotation}; }

	/** Changes some of that, such as `{text: 'Gate 5'}`. */
	setForm({points, text = this.text, rotation = this.rotation}: Partial<TextForm>): this {
		if (points) { this.setLatLng(points[0]); }
		if (text !== this.text) {
			this.text = text;
			if (text !== textIn(this.words)) { this.words.textContent = text; } // not while people type it
		}
		this.rotation = rotation;
		this.turn();
		return this;
	}

	private turn(): void { this.words.style.transform = `translate(-50%, -50%) rotate(${this.rotation}deg)`; }

	/** The text and the rotation are in the properties, as `shape`. */
	toGeoJSON(precision?: number | false): Feature<Point> {
		const feature = super.toGeoJSON(precision), {text, rotation} = this;
		return {...feature, properties: {...feature.properties, shape: {type: 'text', ...roundSizes({text, rotation})}}};
	}
}

/** What someone has typed. */
export const textIn = (words: HTMLElement): string => words.innerText.trim();

export const text: ShapeType = {
	type: 'text',
	tool: 'text',
	closed: true,
	edges: false,
	minPoints: 1,
	point: 'center',
	handles: [['rotate']],
	sizes: ['text', 'rotation'],

	is: layer => layer instanceof TextLabel,
	start: (points, sizes) => ({text: '', rotation: 0, ...sizes, points}),
	create: ({points, text, rotation}, options) => new TextLabel((points as LatLng[])[0], {...options, text, rotation}),
	getForm: layer => (layer as TextLabel).form as unknown as Form,
	setForm: (layer, form) => { (layer as TextLabel).setForm(form as unknown as TextForm); },
	resize: (form, sizes) => ({...form, ...sizes}),
	fields: ({rotation}) => [{name: 'rotation', group: 'rotation', unit: 'angle', value: turned(rotation)}],
	enter: (form, _name, value) => ({...form, rotation: turned(value)}),
	measure: ({points, rotation}) => ({rotation: turned(rotation), position: (points as LatLng[])[0]}),

	onScreen(layer, map) {
		const {form: {points: [place], rotation}, words: {offsetWidth, offsetHeight}} = layer as TextLabel;
		const center = map.latLngToLayerPoint(place);
		const box = {center, width: offsetWidth + 2 * MARGIN, height: offsetHeight + 2 * MARGIN, angle: rotation * RADIANS};
		const corners = cornersOf(box);
		return {
			outline: [corners],
			closed: true,
			handles: [[{x: center.x, y: center.y, kind: 'center', hidden: true}], [above(pointOf(box, 0, 1), center)]],
			guides: [[...corners, corners[0]]]
		};
	},

	move(form, corner, to, map, lock = false) {
		if (!corner.part) { return {form: {...form, points: [to]}, corner}; }
		const center = map.project((form.points as LatLng[])[0]), {x, y} = map.project(to).subtract(center);
		return {form: {...form, rotation: turned(inSteps(Math.atan2(x, -y) / RADIANS, lock))}, corner};
	},

	shift: shiftPoints,
	step: (form, {part}, steps) => part ? {...form, rotation: turned(Math.round(form.rotation) + steps)} : undefined,
	save: ({text, rotation}) => ({text, rotation}),

	read(geometry, points, saved, map) {
		const {type, text, rotation = 0} = saved ?? {}, form = marker.read(geometry, points, saved, map);
		return form && type === 'text' && typeof text === 'string' && text.trim() && Number.isFinite(rotation) ?
			{points: [form.points], text, rotation} : undefined;
	}
};
