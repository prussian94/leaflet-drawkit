// Cuts, splits and joins shapes. The math is in geo/overlay.ts. This makes flat areas and lines for it, and turns the results
// into changes that can be undone.
import * as L from 'leaflet';
import type {LatLng, Layer, Map as LeafletMap, Polyline} from 'leaflet';
import {divide, divideLine, joinLines, subtract, subtractFromLine, unite, type Area} from './geo/overlay.ts';
import {copyForm, DECIMALS, partsOf, type Points} from './geo/points.ts';
import type {XY} from './geo/screen.ts';
import {inherit} from './geojson.ts';
import type {Change} from './history.ts';
import {takePlace} from './order.ts';
import {shapeNamed, shapeOf} from './shapes/index.ts';

/** A shape on a flat map. */
interface Flat {
	/** Whether it's an area and not a line. */
	closed: boolean;
	isNonzero: boolean;
	/** An area has rings in each part. A line has only itself in there. */
	parts: XY[][][];
}

/** Points in saved data are rounded, so two that were at the same place can be this far away from each other, in degrees. */
const REACH = 1.5 * 10 ** -DECIMALS;
/** To find out how large a degree is on the map, this many points are enough. */
const SAMPLES = 20;

/** Whether something is an area or a line, which can be cut. Markers, dots and texts can't. */
export function canCombine(layer: Layer): boolean {
	const type = layer instanceof L.Path ? shapeOf(layer) : undefined;
	return !!type && (type.closed || type.edges || !!type.outline);
}

export class Combiner {
	/** The place that each point on the flat map was made from. What stays is exactly where it was. */
	private readonly places = new Map<XY, LatLng>();

	/** `look` returns the options that new shapes get from one that they were made from. */
	constructor(private readonly map: LeafletMap, private readonly look: (layer: Layer) => object) {}

	/** Takes an area out of shapes. */
	cut(area: Layer, layers: readonly Layer[]): Change[] {
		const {closed, isNonzero, parts} = this.flatten(area) ?? {}, cutter = {rings: parts?.flat() ?? [], isNonzero};
		if (!closed) { throw new Error('Only an area can be cut out of shapes, such as a polygon or a circle.'); }
		return this.each(area, layers, (part, reach) => part instanceof Array ?
			subtractFromLine(part, cutter, reach)?.map(line => [line]) ?? null : subtract(part, cutter, reach));
	}

	/** Divides shapes where a line goes through them. */
	split(line: Layer, layers: readonly Layer[]): Change[] {
		const {closed, parts} = this.flatten(line) ?? {closed: true}, lines = parts?.flat() ?? [];
		if (closed) { throw new Error('Only a line can split shapes.'); }
		return this.each(line, layers, (part, reach) => part instanceof Array ?
			divideLine(part, lines, reach)?.map(piece => [piece]) ?? null : divide(part, lines, reach));
	}

	/** Joins shapes to the first one of them. */
	merge(layers: readonly Layer[]): Change[] {
		const flats = layers.flatMap(layer => this.flatten(layer) ?? []), [first, ...others] = layers, [flat] = flats;
		if (layers.length < 2 || flats.length < layers.length || flats.some(({closed}) => closed !== flat.closed)) {
			throw new Error('Only areas can be joined to areas, and lines to lines.');
		}
		const all = flats.flatMap(({parts}) => parts), reach = this.reachFor(all.flat());
		const parts = flat.closed ?
			unite(flats.flatMap(({isNonzero, parts}) => parts.map((rings): Area => ({rings, isNonzero}))), reach) :
			[[joinLines(all.flat(), reach)]];
		return [
			...this.replace(first, flat, parts, []),
			...others.map(layer => ({layer, before: this.formOf(layer), after: null}))
		];
	}

	private formOf(layer: Layer) { return copyForm(shapeOf(layer)!.getForm(layer)); }

	/** What people see of a shape. Returns nothing for one that can't be cut, such as a marker. */
	private flatten(layer: Layer): Flat | undefined {
		const type = shapeOf(layer);
		if (!type || !canCombine(layer)) { return undefined; }
		const form = type.getForm(layer), outline = type.outline?.(form, this.map), {closed} = outline ?? type, {points} = form;
		const isMulti = (points as Points[][])[0]?.[0] instanceof Array; // then each part has its own holes
		const parts = outline && closed ? [outline.lines] :
			closed ? (isMulti ? points : [points]) as LatLng[][][] : (outline?.lines ?? partsOf(points)).map(line => [line]);
		const {fillRule} = (layer as Polyline).options;
		return {
			closed,
			isNonzero: fillRule === 'nonzero',
			parts: parts.map(rings => rings.filter(ring => ring.length).map(ring => this.toFlat(ring))).filter(rings => rings.length)
		};
	}

	private toFlat(line: readonly LatLng[]): XY[] {
		return line.map(place => {
			const {x, y} = this.map.project(place, 0), point = {x, y};
			this.places.set(point, place);
			return point;
		});
	}

	/** From parts on the flat map to the points of a polygon or a line. */
	private toPoints(parts: XY[][][], closed: boolean): Points {
		const all = parts.map(lines => lines.map(line => line.map(p =>
			this.places.get(p)?.clone() ?? this.map.unproject(new L.Point(p.x, p.y), 0))));
		return closed ? all.length > 1 ? all : all[0] : all.length > 1 ? all.flat() : all[0][0];
	}

	/** How close together points are that should be at the same place. Close to the poles, a degree is larger on the map. */
	private reachFor(lines: readonly (readonly XY[])[]): number {
		const points = lines.flat(), step = Math.ceil(points.length / SAMPLES), {map} = this, size = 1e-4; // in degrees
		return REACH * Math.max(...points.filter((_, i) => i % step === 0).flatMap(p => {
			const {lat, lng} = this.places.get(p) as LatLng, isUp = lat < 0; // away from the pole
			const others = [new L.LatLng(lat + (isUp ? size : -size), lng), new L.LatLng(lat, lng + size)];
			return others.map(other => map.project(other, 0).distanceTo(new L.Point(p.x, p.y)) / size);
		}));
	}

	/** Changes each part of the shapes that are near a tool. `pieces` returns `null` for a part that stays as it is. */
	private each(
		tool: Layer, layers: readonly Layer[], pieces: (part: Area | XY[], reach: number) => XY[][][] | null
	): Change[] {
		const reach = this.reachFor([[...this.places.keys()]]); // of the tool, because there's nothing else yet
		const around = new L.LatLngBounds([...this.places.values()]).pad(1); // some of Leaflet's bounds are off by a pixel
		return layers.flatMap(layer => {
			if (layer === tool || !canCombine(layer)) { return []; }
			if (this.map.hasLayer(layer) && !around.intersects((layer as Polyline).getBounds())) { return []; }
			const flat = this.flatten(layer);
			if (!flat) { return []; }
			const results = flat.parts.map(part => pieces(flat.closed ? {rings: part, isNonzero: flat.isNonzero} : part[0], reach));
			if (!results.some(Boolean)) { return []; }

			// The shape goes on as its largest piece, and what's cut off are new shapes. Other parts of it stay in there.
			const main: XY[][][] = [], others: XY[][][] = [];
			results.forEach((some, i) => {
				const [first, ...more] = some ? this.sort(layer, flat, some) : [flat.parts[i]];
				if (first) { main.push(first); }
				others.push(...more);
			});
			return this.replace(layer, flat, main, others);
		});
	}

	/** The piece that a shape goes on as, and then the others. For an arrow, that's the one with the tip. */
	private sort(layer: Layer, flat: Flat, pieces: XY[][][]): XY[][][] {
		if (flat.closed) { return pieces; }
		const value = ([line]: XY[][]) => this.hasTip(layer, flat, line) ? Infinity :
			line.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0, 0);
		return [...pieces].sort((a, b) => value(b) - value(a));
	}

	/** Whether this is the end of an arrow without a width. Then it's still an arrow. */
	private hasTip(layer: Layer, {closed, parts}: Flat, line: XY[]): boolean {
		return !closed && shapeOf(layer)?.type === 'arrow' && line[line.length - 1] === parts[0][0].at(-1);
	}

	/**
	 * The changes that turn a shape into other ones. Polygons and lines stay the same layers. What has sizes becomes a polygon
	 * or a line, because those sizes don't say any more what it looks like.
	 */
	private replace(layer: Layer, flat: Flat, main: XY[][][], others: XY[][][]): Change[] {
		const {closed} = flat, type = shapeOf(layer)?.type, before = this.formOf(layer);
		const stays = type === 'polygon' || type === 'line' || main.length === 1 && this.hasTip(layer, flat, main[0][0]);
		const made = [...stays ? [] : [main], ...others.map(piece => [piece])].filter(parts => parts.length);
		return [
			{layer, before, after: stays && main.length ? {...before, points: this.toPoints(main, closed)} : null},
			...made.map((parts): Change => {
				const after = {points: this.toPoints(parts, closed)};
				const {fillRule: _fillRule, radius: _radius, ...look} = this.look(layer) as {fillRule?: string; radius?: number};
				const next = shapeNamed(closed ? 'polygon' : 'line').create(after, look);
				inherit(next, layer);
				takePlace(next, layer);
				return {layer: next, before: null, after};
			})
		];
	}
}
