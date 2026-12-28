import * as L from 'leaflet';
import type {
	CircleMarkerOptions, LatLng, Layer, Map as LeafletMap, MarkerOptions, PathOptions, Point, PolylineOptions
} from 'leaflet';
import type {Geometry} from 'geojson';
import {shortest} from '../geo/angle.ts';
import {mapNested, type Form, type Points} from '../geo/points.ts';
import type {XY} from '../geo/screen.ts';
import {isCoarse} from '../input.ts';
import type {Rules} from '../rules.ts';
import type {TextLabelOptions} from './label.ts';

/**
 * The options for new shapes of each type: Leaflet's own, such as `{polygon: {color: 'red'}}`, rules, and sizes. A size
 * that's given here isn't asked for while drawing.
 */
export interface ShapeOptions {
	line?: PolylineOptions & Rules;
	polygon?: PolylineOptions & Rules;
	rectangle?: PolylineOptions & {width?: number; height?: number; rotation?: number};
	circle?: PathOptions & {radius?: number};
	ellipse?: PolylineOptions & {radiusX?: number; radiusY?: number; rotation?: number};
	arc?: PolylineOptions & {radiusX?: number; radiusY?: number; rotation?: number; start?: number; end?: number};
	sector?: PolylineOptions & {innerRadius?: number; outerRadius?: number; start?: number; end?: number};
	arrow?: PolylineOptions & Rules & {width?: number};
	corridor?: PolylineOptions & Rules & {width?: number};
	orbit?: PolylineOptions & Rules & {width?: number};
	marker?: MarkerOptions;
	circleMarker?: CircleMarkerOptions;
	multiPoint?: MarkerOptions & Pick<Rules, 'maxPoints'>;
	text?: TextLabelOptions;
}

/** The type of a shape. In TypeScript, adding your own one to `ShapeOptions` adds it here too. */
export type ShapeName = keyof ShapeOptions;

/** The options for all tools. For cutting and splitting, that's how the area or the line looks while it's drawn. */
export interface ToolOptions extends ShapeOptions {
	cut?: PolylineOptions & Rules;
	split?: PolylineOptions & Rules;
	merge?: object;
}

/** What `draw.start()` can start: drawing a shape, or cutting, splitting and joining those that are there. */
export type ToolName = keyof ToolOptions;

/** The size of a shape, in meters and square meters. On a flat map, such as a floor plan, it's in the map's own units. */
export interface Measurements {
	/** The length of a line. */
	length?: number;
	/** The width of a rectangle, through its middle. */
	width?: number;
	/** The height of a rectangle, through its middle. */
	height?: number;
	/** The radius of a circle. */
	radius?: number;
	/** How far from its center a sector starts. It's 0 for a slice of a pie. */
	innerRadius?: number;
	/** How far from its center a sector ends. */
	outerRadius?: number;
	/** The radius of an ellipse or an arc at a right angle to its rotation. */
	radiusX?: number;
	/** The radius of an ellipse or an arc in the direction of its rotation. */
	radiusY?: number;
	/** How far a rectangle or an ellipse is turned: degrees clockwise, from 0 to 360. */
	rotation?: number;
	/** The angle of an arc or a sector, in degrees. */
	angle?: number;
	/** Where an arc or a sector starts and ends, seen from its center: degrees clockwise from north, from 0 to 360. */
	direction?: number[];
	/** The length of all edges of a polygon, with those of its holes, or the way around a circle. */
	perimeter?: number;
	/** The area of a polygon, without its holes, or of a circle. */
	area?: number;
	/** Where a marker or a text is. */
	position?: LatLng;
}

/** What a number measures. Without a unit, it's only a number, such as the tips of a star. */
export type FieldUnit = 'length' | 'angle' | 'number' | 'position';

/** A number that people can type, or a position. */
export interface Field {
	/** What it's called, as the name of a text or the text itself. */
	name: string;
	/** The measurement that it's part of: both radii of a sector are in `radius`, for example. */
	group: string;
	unit: FieldUnit;
	/** What it is now. */
	value: number | LatLng;
}

/** Whether a field has this value now. The number can be a tiny bit off, and angles start again after 360 degrees. */
export function hasValue(fields: readonly Field[], name: string, value: Field['value']): boolean {
	const {unit, value: now} = fields.find(field => field.name === name) ?? {};
	if (typeof now !== 'number' || typeof value !== 'number') { return !!now; }
	return unit === 'angle' ? Math.abs(shortest(now - value)) < 1e-5 : Math.abs(now - value) <= 1e-6 * Math.abs(value);
}

/** Numbers by the names of their fields or sizes. */
export interface Values { [name: string]: number }

/** What a handle does. A `corner` can go anywhere, and an `edge` is a point on a circle. */
export type HandleKind = 'corner' | 'side' | 'rotate' | 'center' | 'edge';

/** A handle of a shape: which group it's in, and its place there. The lines or rings of its points come first. */
export interface Corner {
	part: number;
	index: number;
}

/** The place of a handle on screen. */
export interface HandlePlace extends XY {
	/** Missing for a `corner`. */
	kind?: HandleKind;
	/** Which way it can go, in degrees clockwise from the right. Missing if it can go anywhere. */
	angle?: number;
	/** For a handle away from the shape: where the line to it starts. */
	stem?: XY;
	/** For the middle of a text: it isn't painted, but the arrow keys can move it. */
	hidden?: boolean;
}

/** Where a shape is on screen, in pixels of the map pane. */
export interface OnScreen {
	/** Its lines or rings. */
	outline: XY[][];
	/** Whether each part of the outline goes back to where it starts. */
	closed: boolean;
	/** Its points, and then its other handles. */
	handles: HandlePlace[][];
	/** Thin lines below the handles, which show what the shape is made from. */
	guides?: XY[][];
	/** Thick lines around other shapes, which show what a tool works on. */
	marks?: XY[][];
}

/** What GeoJSON has no place for. It's saved in the properties of a feature, as `shape`. */
export interface Saved {
	type: string;
	[size: string]: unknown;
}

/** Something that people set after placing the points of a shape, such as its radius. */
export interface Step {
	/** What to do, as the name of a text. */
	hint: string;
	/** The handle that this is like. */
	kind: HandleKind;
	/** The sizes that it sets. If they're all given in the options, there's nothing to do. */
	sets: readonly string[];
	/** The fields that people can type into instead. */
	fields: readonly string[];
	/** The shape when the pointer is at this place. `last` is what it was before that, and `fixed` doesn't change. */
	pull(form: Form, to: LatLng, map: LeafletMap, lock: boolean, last: Form, fixed: Values): Form;
}

/** Everything the library needs to know about one kind of shape. A form is never changed, only replaced by a new one. */
export interface ShapeType {
	readonly type: ShapeName;

	/** The name and the icon of a shape that an app has added. */
	readonly label?: string;
	readonly icon?: string;

	/**
	 * How it's drawn: `path` takes points until it's finished, `drag` goes from one point to another, `point` takes one, and
	 * after `text` takes one, people type.
	 */
	readonly tool: 'path' | 'drag' | 'point' | 'text';

	/** What to do first, as the name of a text. */
	readonly hint?: string;

	/** Whether the last point connects to the first. */
	readonly closed: boolean;

	/** Whether there are edges between its points, which people can add more points on. */
	readonly edges: boolean;

	/** The fewest points that make a shape. For a shape with several parts, the fewest in each part. */
	readonly minPoints: number;

	/** The most points, if that's part of what the shape is. */
	readonly maxPoints?: number;

	/** What its points are, as the name of a text. The others below are too, or they're the text itself. */
	readonly point: 'corner' | 'center';

	/** The names of its other handles, in groups. */
	readonly handles?: readonly (readonly string[])[];

	/** The sizes that it has besides its points, for its options and for `draw.update()`. */
	readonly sizes?: readonly string[];

	/** What to set after placing its points, in this order. */
	readonly steps?: readonly Step[];

	/** Whether a layer is this kind of shape. */
	is(layer: Layer): boolean;

	/** The shape after placing its points. It has these sizes, and others that look good on screen. */
	start(points: LatLng[], sizes: object, map: LeafletMap): Form;

	create(form: Form, options?: object): Layer;

	/** How a layer is now. The points are the layer's own, not a copy. */
	getForm(layer: Layer): Form;

	setForm(layer: Layer, form: Form): void;

	/** The shape with other sizes. Missing if it has none. */
	resize?(form: Form, sizes: object, map: LeafletMap): Form;

	/** What people can type to change it, besides the place of a point. */
	fields?(form: Form, map: LeafletMap): Field[];

	/** The shape after typing a number into a field, or nothing if it can't have that one. */
	enter?(form: Form, name: string, value: number, map: LeafletMap): Form | undefined;

	measure(form: Form, map: LeafletMap): Measurements;

	/** Thin lines that show what the shape is made from. They're also in what `onScreen` returns. */
	guides?(form: Form, map: LeafletMap): readonly (readonly LatLng[])[];

	/** What people see on the map, as a plain polygon or a line. Missing if that's what is saved anyway. */
	outline?(form: Form, map: LeafletMap): {closed: boolean; lines: LatLng[][]};

	onScreen(layer: Layer, map: LeafletMap): OnScreen;

	/**
	 * Moves a handle to a place. With `middle`, it adds a point there instead. `lock` is for the Shift key, and keeps the
	 * proportions for example. `last` is the form that this returned for the last place, if it's still the same drag.
	 * Returns the new form, and which handle is at that place now.
	 */
	move(
		form: Form, handle: Corner & {middle?: boolean}, to: LatLng, map: LeafletMap, lock?: boolean, last?: Form
	): {form: Form; corner: Corner};

	/** Moves the whole shape. The way is in pixels at zoom 0. */
	shift(form: Form, way: Point, map: LeafletMap): Form;

	/** What the arrow keys do to a handle that isn't moved by pixels, such as the one that turns a rectangle. */
	step?(form: Form, corner: Corner, steps: number, map: LeafletMap): Form | undefined;

	/** What to save besides the geometry. Missing if the geometry says everything. */
	save?(form: Form): object;

	/** The form that saved data has, or nothing if this isn't the right kind of shape for it. */
	read(geometry: Geometry['type'], points: Points, saved: Partial<Saved> | undefined, map: LeafletMap): Form | undefined;
}

/** How far from a shape the handle that turns it is, in pixels. A finger needs more room. */
const STEM = {mouse: 24, touch: 36};

/** The place for the handle that turns a shape: further away from its center than a point on its edge. */
export function above(edge: XY, center: XY): HandlePlace {
	const x = edge.x - center.x, y = edge.y - center.y, length = Math.hypot(x, y), stem = isCoarse() ? STEM.touch : STEM.mouse;
	return {
		x: edge.x + (length ? x / length : 0) * stem, y: edge.y + (length ? y / length : -1) * stem, kind: 'rotate', stem: edge
	};
}

/** Moves all points the same way on screen, so the shape looks the same there, like in other drawing programs. */
export function shiftPoints({points, ...sizes}: Form, way: Point, map: LeafletMap): Form {
	return {...sizes, points: mapNested<LatLng, LatLng>(points, p => {
		const {lat, lng} = map.unproject(map.project(p, 0).add(way), 0);
		return new L.LatLng(lat, lng, p.alt);
	})};
}
