import * as L from 'leaflet';
import type {LatLng, LatLngExpression, Layer, Map as LeafletMap, Point, PolylineOptions, Polyline} from 'leaflet';
import type {Feature} from 'geojson';
import {RADIANS, turned} from '../geo/angle.ts';
import {Ground} from '../geo/ground.ts';
import {areaOf, lengthOf} from '../geo/measure.ts';
import {partsOf, roundSizes, type Form} from '../geo/points.ts';
import {isInside, type XY} from '../geo/screen.ts';
import {exactly, isWebMercator, layerPoint} from '../leaflet.ts';
import {movePoint} from './path.ts';
import {
	above, shiftPoints, type Field, type HandleKind, type HandlePlace, type Measurements, type ShapeName, type ShapeType,
	type Values
} from './shape.ts';

/** The sizes of a shape, by name. Lengths are in meters and angles in degrees. */
export type Sizes = {[name: string]: number};

/** Where a shape is and how large: its points and its sizes. */
export type ShapeForm<S> = Readonly<S> & {readonly points: readonly LatLng[]};

/** What's known about a drag, besides where it is now. */
export interface Drag<S> {
	/** Which handle it is, if there are several. */
	index: number;
	/** Whether the Shift key is down, for round angles and equal sizes. */
	lock: boolean;
	/** The shape a moment ago. `form` is how it was before the drag. */
	last: ShapeForm<S>;
	/** What people have typed while drawing, by the names of the fields. `form` has these values already. */
	fixed: Readonly<Values>;
}

/** Something that people drag to change the size of a shape. */
export interface HandleDefinition<S> {
	/** What it's called, for screen readers. A list of names makes several handles, for the places that `at` returns. */
	name: string | readonly string[];
	/** The sizes that it changes. */
	sets: keyof S | readonly (keyof S)[];
	/** Where it is. */
	at(form: ShapeForm<S>, ground: Ground): LatLng | readonly LatLng[];
	/** The new sizes when it's dragged to a place. */
	pull(form: ShapeForm<S>, to: LatLng, ground: Ground, drag: Drag<S>): Partial<S>;
	/** What the arrow keys do. By default, they move it by a pixel. */
	step?(form: ShapeForm<S>, steps: number, index: number): Partial<S>;
	/** Its look: a point, a bar for the side of a shape, or a point above the shape that turns it. */
	kind?: 'edge' | 'side' | 'rotate';
	/** For a handle away from the shape: where a thin line to it starts. */
	stem?(form: ShapeForm<S>, ground: Ground): LatLng;
	/**
	 * What people have to do while drawing, such as "Set the radius". Without this, drawing doesn't ask for these sizes,
	 * and the shape gets the default ones.
	 */
	hint?: string;
}

/** A number that people can type to change a shape. */
export interface FieldDefinition<S> {
	/** What it's called, such as `'Tips'`. It can also be the name of one of the library's texts, such as `'width'`. */
	name: string;
	/** What it measures: `'length'` is in meters, and `'angle'` in degrees. Without this, it's only a number. */
	unit?: 'length' | 'angle';
	/** The measurement that it's part of. By default, that's the one with the same name. */
	group?: string;
	/** What it is now. If this returns nothing, the shape doesn't have this field at the moment. */
	get(form: ShapeForm<S>): number | undefined;
	/** The sizes after typing another number. Returns nothing if the shape can't have that one. */
	set(form: ShapeForm<S>, value: number): Partial<S> | undefined;
}

/** What the sizes of our own shapes are part of. */
const GROUPS: {[size: string]: string | undefined} = {
	radiusX: 'radius', radiusY: 'radius', innerRadius: 'radius', outerRadius: 'radius', start: 'direction', end: 'direction'
};
const LENGTHS = ['width', 'height', 'length', 'radius'], ANGLES = ['rotation', 'angle', 'direction'];

/** What a size is a part of, and what it measures, as its name says. */
export function kindOf(size: string): {group: string; unit?: 'length' | 'angle'} {
	const group = GROUPS[size] ?? size;
	return {group, unit: LENGTHS.includes(group) ? 'length' : ANGLES.includes(group) ? 'angle' : undefined};
}

/** The field for a size. */
export function fieldFor<S extends Sizes>(size: keyof S & string): FieldDefinition<S> {
	const kind = kindOf(size);
	return {...kind, name: size, get: form => form[size], set: (_, value) => sizeFrom(size, value) as Partial<S> | undefined};
}

/** A direction starts again after 360 degrees. Other sizes stay as they are, also an angle: that can be the whole way around. */
export const inRange = (size: string, value: number): number =>
	kindOf(size).unit === 'angle' && size !== 'angle' ? turned(value) : value;

/** A size with the number that someone typed, or nothing if it can't have that one. */
export const sizeFrom = (size: string, value: number): Values | undefined =>
	kindOf(size).unit === 'length' && value <= 0 ? undefined : {[size]: inRange(size, value)};

/** Everything that makes a new kind of shape. */
export interface ShapeDefinition<S extends Sizes> {
	/** Its name for `draw.start()`, and in saved data. */
	type: string;
	/** Its name on the toolbar. */
	label?: string;
	/** The inside of an SVG icon that's 24 by 24 large. */
	icon?: string;
	/** Its sizes, with the default of each one. They can have any names except `points` and `type`. */
	sizes: S;
	/** The fewest points that it needs. The default is 1, which is its center for example. */
	minPoints?: number;
	/** The most points that it can have. By default, that's the same number. */
	maxPoints?: number;
	/** Whether it's an area. That's the default, and a shape that isn't one is a line. */
	closed?: boolean;
	/** How it looks, unless its options say something else. */
	style?: PolylineOptions;
	/** Works out its line or ring from its points and sizes. It can also have several. */
	outline(form: ShapeForm<S>, ground: Ground): LatLng[] | LatLng[][];
	/** What to drag to change its sizes. Its points have handles anyway. */
	handles?: readonly HandleDefinition<S>[];
	/** Thin lines that show while it's drawn or selected, such as the middle of a corridor. */
	guides?(form: ShapeForm<S>, ground: Ground): readonly (readonly LatLng[])[];
	/** What to measure. `outline()` returns the length of its line, or its perimeter and area. That's the default. */
	measure?(form: ShapeForm<S>, ground: Ground, outline: () => Measurements): Measurements;
	/** The numbers that people can type to change it: names of sizes, or more about them. By default, that's all sizes. */
	fields?: readonly ((keyof S & string) | FieldDefinition<S>)[];
	/**
	 * The steps of drawing after its points, if they aren't the same as the handles with a hint. `fields` are the names of
	 * those that people can type into meanwhile. By default, that's the ones for the sizes that it sets.
	 */
	steps?: readonly (Pick<HandleDefinition<S>, 'sets' | 'pull'> & {hint: string; kind?: HandleKind; fields?: readonly string[]})[];
	/** The sizes that a line has until people set them. They should look good on the screen. */
	start?(points: readonly LatLng[], ground: Ground): Partial<S>;
}

/** A shape on the map. It's a normal Leaflet layer that also has sizes. */
export interface ShapeLayer<S> extends Polyline {
	/** Its points and sizes. */
	readonly form: ShapeForm<S>;
	/** Changes some of them, such as `{width: 500}`. */
	setForm(change: Partial<S> & {points?: LatLngExpression | readonly LatLngExpression[]}): this;
}

export type ShapeClass<S> = new (
	points: LatLngExpression | readonly LatLngExpression[], options?: PolylineOptions & Partial<S>
) => ShapeLayer<S>;

/** The parts of Leaflet's lines and polygons that this uses, also the private ones. They're the same in both versions. */
interface LeafletPath {
	feature?: Feature;
	options: PolylineOptions;
	_parts: Point[][];
	_renderer: {_updatePoly(layer: unknown, closed: boolean): void};
	_containsPoint(p: Point): boolean;
	getLatLngs(): unknown;
	setLatLngs(latlngs: LatLng[] | LatLng[][]): this;
	beforeAdd(map: LeafletMap): void;
	onAdd(map: LeafletMap): void;
}

const listOf = <T>(some: T | readonly T[]) => (Array.isArray(some) ? some : [some]) as readonly T[];

/** Whether rings are more than only straight lines. */
const hasArea = (rings: LatLng[][]) => rings.some(ring => ring.length > 2);

function toLatLngs(points: LatLngExpression | readonly LatLngExpression[]): LatLng[] {
	const isOne = !Array.isArray(points) || typeof points[0] === 'number';
	return new L.Polyline((isOne ? [points] : points) as LatLngExpression[]).getLatLngs() as LatLng[];
}

/** Makes the class for a new kind of shape, and tells the library all about it. */
export function shapeFrom<S extends Sizes>(definition: ShapeDefinition<S>): ShapeType & {Class: ShapeClass<S>} {
	const {
		closed = true, guides, handles = [], icon, label, minPoints = 1, maxPoints = minPoints, outline, sizes, start, style, type
	} = definition;
	const names = Object.keys(sizes), isLine = maxPoints > 1;
	const save = (form: Form) => Object.fromEntries(names.map(name => [name, form[name]]));
	const steps = definition.steps ?? handles.flatMap(({hint, kind, pull, sets}) => hint ? {hint, kind, pull, sets, fields: undefined} : []);
	const fields = (definition.fields ?? names as (keyof S & string)[]).map(field => typeof field === 'string' ? fieldFor<S>(field) : field);

	const Path = (closed ? L.Polygon : L.Polyline) as unknown as new (points: LatLng[], options: object) => LeafletPath;

	class Shape extends Path {
		private own: ShapeForm<S>;
		private ground = new Ground();
		/** Whether its outline is only made of straight lines, such as an arrow without a width. */
		private isOpen = !closed;

		constructor(points: LatLngExpression | LatLngExpression[], options: object = {}) {
			const own: Sizes = {}, given: {[name: string]: any} = {...options};
			for (const name of names) {
				own[name] = given[name] ?? sizes[name];
				delete given[name];
			}
			super([], {...style, ...given});
			this.own = {...own as S, points: toLatLngs(points)};
			this.update();
		}

		get form(): ShapeForm<S> { return {...this.own}; }

		setForm({points, ...change}: Form): this {
			this.own = {...this.own, ...change, points: points ? toLatLngs(points as LatLng) : this.own.points};
			return this.update();
		}

		private update(): this {
			this.ground.hasPixels = false;
			const lines = outline(this.own, this.ground), [point] = this.own.points;
			this.isOpen = !closed || !hasArea(partsOf(lines));
			// a shape without a length is a dot, so that people can still find it
			return this.setLatLngs(point && !partsOf(lines)[0].length ? [point, point, point] : lines);
		}

		beforeAdd(map: LeafletMap): void {
			const {hasPixels} = this.ground;
			super.beforeAdd(map);
			this.ground = new Ground(map);
			this.ground.hasPixels = hasPixels;
			if (!isWebMercator(map)) { this.update(); }
		}

		onAdd(map: LeafletMap): void {
			super.onAdd(map);
			this.resize();
		}

		getEvents(): object { return {zoomend: this.resize}; }

		/** Works out again what has the same size in pixels at every zoom. */
		private resize(): void {
			if (this.ground.hasPixels) { this.update(); }
		}

		/** What GeoJSON has no place for is in the properties, as `shape`. */
		toGeoJSON(precision?: number | false): Feature {
			const {feature, own} = this, plain = isLine ? new L.Polyline([...own.points]) : new L.Marker(own.points[0]);
			const properties = {...feature?.properties, shape: {type, ...roundSizes(save(own as unknown as Form))}};
			Object.assign(plain, {feature: {type: 'Feature', ...feature, properties}});
			return plain.toGeoJSON(precision);
		}

		/** Leaflet would also draw the way back from the end of a line, and then dashes aren't right any more. */
		_updatePath(): void { this._renderer._updatePoly(this, !this.isOpen); }

		/** On a canvas, Leaflet always looks for holes, also where the fill rule says that there are none. */
		_containsPoint(p: Point): boolean {
			return super._containsPoint(p) || this.options.fillRule === 'nonzero' && isInside(p, this._parts, true);
		}
	}
	Object.assign(Shape.prototype, exactly);

	const formOf = (form: Form) => form as unknown as ShapeForm<S>;

	const enter = (form: Form, name: string, value: number): Form | undefined => {
		const change = fields.find(field => field.name === name)?.set(formOf(form), value);
		return change && {...form, ...change};
	};
	/** A shape while it's drawn, with the sizes that the pointer can't change. */
	const fix = (form: Form, fixed: Values): Form => Object.entries(fixed).reduce<Form>((now, [name, value]) =>
		fields.some(field => field.name === name) ? enter(now, name, value) ?? now :
			names.includes(name) ? {...now, [name]: value} : now, form);

	return {
		Class: Shape as unknown as ShapeClass<S>,
		type: type as ShapeName,
		label,
		icon,
		tool: isLine ? 'path' : 'drag',
		hint: 'centerFirst',
		closed: false,
		edges: isLine,
		minPoints,
		maxPoints,
		point: isLine ? 'corner' : 'center',
		handles: handles.map(({name}) => listOf(name)),
		sizes: names,
		steps: steps.map(({hint, kind = 'edge', pull, sets, fields: typed}) => ({
			hint,
			kind,
			sets: listOf(sets) as string[],
			fields: typed ?? fields.map(({name}) => name).filter(name => listOf(sets).includes(name)),
			pull(form, to, map, lock, last, fixed) {
				const before = fix(form, fixed); // the pointer means something else when an ellipse is turned, for example
				return fix({...before, ...pull(formOf(before), to, new Ground(map), {index: 0, lock, last: formOf(last), fixed})}, fixed);
			}
		})),

		resize: (form, sizes) => ({...form, ...sizes}),
		fields: form => fields.flatMap(({get, group, name, unit}): Field[] => {
			const value = get(formOf(form));
			return value === undefined ? [] : [{name, group: group ?? name, unit: unit ?? 'number', value}];
		}),
		enter,

		is: layer => layer instanceof Shape,
		guides: guides && ((form, map) => guides(formOf(form), new Ground(map))),

		outline(form, map) {
			const lines = partsOf(outline(formOf(form), new Ground(map)));
			// an arrow without a width has no area, and the size of its head is in pixels
			return closed && !hasArea(lines) ? {closed: false, lines: [form.points as LatLng[]]} : {closed, lines};
		},

		start: (points, given, map) => ({...sizes, ...points.length ? start?.(points, new Ground(map)) : {}, ...given, points}),
		create: ({points, ...own}, options) => new Shape(points as LatLng[], {...options, ...own}) as unknown as Layer,
		getForm: layer => (layer as unknown as Shape).form as unknown as Form,
		setForm: (layer, form) => { (layer as unknown as Shape).setForm(form); },

		measure(form, map) {
			const ground = new Ground(map), whole = () => {
				const lines = outline(formOf(form), ground), length = lengthOf(lines, closed, (a, b) => ground.distance(a, b));
				return closed ? {perimeter: length, area: areaOf(lines, ground.radius)} : {length};
			};
			return definition.measure?.(formOf(form), ground, whole) ?? whole();
		},

		onScreen(layer, map) {
			const form = formOf(this.getForm(layer)), ground = new Ground(map);
			const lines = layer instanceof Shape ? layer.getLatLngs() as LatLng[] : outline(form, ground); // for Leaflet's circles
			const to = (p: LatLng): XY => { const {x, y} = layerPoint(map, p); return {x, y}; };
			const points = form.points.map(p => ({...to(p), kind: isLine ? undefined : 'center'} as HandlePlace));
			return {
				outline: partsOf(lines).map(line => line.map(to)),
				closed,
				handles: [points, ...handles.map(({at, kind = 'edge', sets, stem}) => {
					const placesOf = (some: ShapeForm<S>) => listOf(at(some, ground)).map(to), places = placesOf(form);
					if (kind === 'rotate') { return places.map(place => above(place, points[0])); }

					// a handle goes where it is when the shape is a bit larger
					const larger = placesOf({...form, ...Object.fromEntries(listOf(sets).map(size => [size, form[size] * 1.01 || 1]))});
					return places.map((place, i) => {
						const x = larger[i].x - place.x, y = larger[i].y - place.y;
						const angle = Math.hypot(x, y) > 1e-9 ? Math.atan2(y, x) / RADIANS : undefined;
						return {...place, kind, angle, stem: stem && to(stem(form, ground))};
					});
				})],
				guides: guides?.(form, ground).map(line => line.map(to))
			};
		},

		move(form, handle, to, map, lock = false, last = form) {
			const {part, index} = handle;
			if (!part) { return movePoint(form, handle, to, map); }
			const {at, pull} = handles[part - 1], ground = new Ground(map);
			const next = {...form, ...pull(formOf(form), to, ground, {index, lock, last: formOf(last), fixed: {}})};
			// the closest one of its group is where the pointer is now
			const distances = listOf(at(formOf(next), ground)).map(place => ground.distance(place, to));
			return {form: next, corner: {part, index: distances.indexOf(Math.min(...distances))}};
		},

		shift: shiftPoints,

		step(form, {part, index}, steps) {
			const change = part ? handles[part - 1].step?.(formOf(form), steps, index) : undefined;
			return change && {...form, ...change};
		},

		save,

		read(geometry, points, saved) {
			const list = [points].flat() as LatLng[], own = Object.entries(sizes).map(([name, size]) => [name, saved?.[name] ?? size]);
			return geometry === (isLine ? 'LineString' : 'Point') && saved?.type === type && list.length <= maxPoints &&
				own.every(([, size]) => Number.isFinite(size)) ? {...Object.fromEntries(own), points: list} : undefined;
		}
	};
}
