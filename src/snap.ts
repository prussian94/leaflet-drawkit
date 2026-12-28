import * as L from 'leaflet';
import type {FeatureGroup, LatLng, Layer, Map as LeafletMap} from 'leaflet';
import {PANE} from './edit/handles.ts';
import {partsOf, type Points} from './geo/points.ts';
import {type XY} from './geo/screen.ts';
import {guideTo, isSharp, snap, Targets, type Guide, type Hit, type Range} from './geo/snap.ts';
import type {Pointer} from './input.ts';
import {layerPoint} from './leaflet.ts';
import {shapeOf} from './shapes/index.ts';

/** How far away something can be to snap to it, in pixels. For guides, it's half of that. */
const REACH = {mouse: 10, touch: 20};

/** What else is known about a point that's placed or moved. */
export interface Around {
	/** The other points of its shape. It gets guides through these too. */
	own?: readonly LatLng[];
	/** Lines through a place, one with the direction from `a` to `b` and one square to that. */
	lines?: readonly {through: LatLng; a: LatLng; b: LatLng}[];
	/** The shape that it belongs to, if that's on the map already. */
	layer?: Layer | null;
	/** Whether it only snaps to what's right there, and there are no guides. */
	isDirect?: boolean;
}

/** Moves points to corners and edges that are close, and to where they line up with others. Shows why, too. */
export class Snapper {
	/** Whether it does anything. */
	enabled = true;
	/** Layers to snap to besides the drawn shapes. */
	others: readonly Layer[] = [];

	private targets: Targets<LatLng> | null = null;
	/** Which of the targets belong to a shape. */
	private readonly ranges = new Map<Layer, Range>();
	/** The zoom and pixel origin that the targets were worked out for. */
	private view = '';
	/** What it shows: a ring where a point snaps to, and guides. */
	private readonly ring = document.createElement('div');
	private readonly guides = [0, 1].map(() => document.createElement('div'));

	constructor(private readonly map: LeafletMap, private readonly shapes: FeatureGroup) {
		const {guides, ring} = this;
		ring.className = 'ldk-snap';
		for (const guide of guides) { guide.className = 'ldk-guide'; }
		map.getPane(PANE)?.append(...guides, ring);
		this.hide();
		map.on('zoomanim', this.hide, this);
	}

	destroy(): void {
		this.map.off('zoomanim', this.hide, this);
		for (const element of [this.ring, ...this.guides]) { element.remove(); }
	}

	/** Call this when shapes may have changed. */
	forget(): void { this.targets = null; }

	hide(): void {
		for (const element of [this.ring, ...this.guides]) { element.hidden = true; }
	}

	/** Where a point goes when the pointer is at a place. That's the same place if there's nothing to snap to. */
	place({free, latlng, lock, touch}: Pick<Pointer, 'free' | 'latlng' | 'lock' | 'touch'>, around: Around = {}): LatLng {
		this.hide();
		if (!this.enabled || free || lock) { return latlng; }
		const {map} = this, targets = this.load(), at = layerPoint(map, latlng), reach = touch ? REACH.touch : REACH.mouse;
		const without = around.layer ? this.ranges.get(around.layer) : undefined;
		const hit = snap(at, targets, around.isDirect ? [] : this.guidesAt(at, targets, around, without), reach, without);
		return hit ? this.show(hit) : latlng;
	}

	/** The one of several points that's closest to something to snap to, and where that is. */
	closest(points: readonly LatLng[], touch: boolean, layer: Layer): {from: LatLng; to: LatLng} | null {
		this.hide();
		const targets = this.load(), without = this.ranges.get(layer), reach = touch ? REACH.touch : REACH.mouse;
		let best: {from: LatLng; hit: Hit<LatLng>} | null = null, least = Infinity;
		for (const from of points) {
			const at = layerPoint(this.map, from), hit = snap(at, targets, [], reach, without);
			const distance = hit ? Math.hypot(hit.x - at.x, hit.y - at.y) + (hit.item ? 0 : reach) : Infinity; // corners first
			if (hit && distance < least) { best = {from, hit}; least = distance; }
		}
		return best && {from: best.from, to: this.show(best.hit)};
	}

	/** Shows what a point snaps to, and returns the place. */
	private show(hit: Hit<LatLng>): LatLng {
		const {guides, map, ring} = this, {item} = hit;
		ring.hidden = false;
		L.DomUtil.setPosition(ring, new L.Point(hit.x, hit.y));
		hit.guides.forEach(({from}, i) => {
			const {style} = guides[i], x = hit.x - from.x, y = hit.y - from.y;
			guides[i].hidden = false;
			style.width = `${Math.hypot(x, y)}px`;
			style.transform = `translate(${from.x}px, ${from.y}px) rotate(${Math.atan2(y, x)}rad)`;
		});
		if (item) { return new L.LatLng(item.lat, item.lng); } // exactly the same one, so that there's no gap
		const {lat, lng} = map.unproject(map.getPixelOrigin().add([hit.x, hit.y]));
		return new L.LatLng(lat, lng);
	}

	private guidesAt(at: XY, targets: Targets<LatLng>, {lines = [], own = []}: Around, without?: Range): Guide[] {
		const {map} = this, corner = map.containerPointToLayerPoint([0, 0]), size = map.getSize();
		const screen: [XY, XY] = [corner, {x: corner.x + size.x, y: corner.y + size.y}];
		const mine = new Targets<null>();
		for (const p of own) { mine.addCorner(layerPoint(map, p), null); }
		const aligned = [...mine.around(at, screen), ...targets.around(at, screen, without)]
			.flatMap(from => [{from, x: 1, y: 0}, {from, x: 0, y: 1}]);
		const square = lines.flatMap(({a, b, through}) => {
			const way = guideTo(layerPoint(map, a), layerPoint(map, b)), from = layerPoint(map, through);
			return way ? [{from, x: way.x, y: way.y}, {from, x: -way.y, y: way.x}] : [];
		});
		return [...square, ...aligned];
	}

	/** Everything to snap to. */
	private load(): Targets<LatLng> {
		const {map} = this, {x, y} = map.getPixelOrigin(), view = `${map.getZoom()} ${x} ${y}`;
		if (this.targets && view === this.view) { return this.targets; }
		const targets = this.targets = new Targets<LatLng>();
		this.view = view;
		this.ranges.clear();
		for (const layer of [...this.shapes.getLayers(), ...this.others]) {
			const before = targets.count;
			this.add(layer, targets);
			const {corners, edges} = targets.count;
			this.ranges.set(layer, {corners: [before.corners, corners], edges: [before.edges, edges]});
		}
		return targets;
	}

	private add(layer: Layer, targets: Targets<LatLng>): void {
		const {map} = this;
		if (layer instanceof L.LayerGroup) {
			layer.eachLayer(one => { this.add(one, targets); });
			return;
		}
		const type = map.hasLayer(layer) ? shapeOf(layer) : undefined;
		if (!type) { return; }
		const form = type.getForm(layer), to = (p: LatLng) => layerPoint(map, p);
		const hasLines = type.tool !== 'point' && type.tool !== 'text';
		if (!hasLines || type.outline) { // for other shapes, these are the corners of the outline
			for (const p of partsOf(form.points).flat()) { targets.addCorner(to(p), p); }
		}
		if (!hasLines) { return; }

		// our own shapes have worked out their outline already, but an arrow without a width has only separate lines
		const lines = layer instanceof L.Polyline ? partsOf(layer.getLatLngs() as Points) : [], isPlain = lines[0]?.length > 2 || !type.outline;
		const plain = {closed: layer instanceof L.Polygon, lines}, {closed, lines: parts} = !isPlain && type.outline?.(form, map) || plain;
		for (const line of parts) {
			const {length} = line, places = line.map(to);
			const corners = places.map((p, i) => !type.outline || !closed && (!i || i === length - 1) ||
				isSharp(places[(i || length) - 1], p, places[(i + 1) % length]));
			places.forEach((p, i) => {
				const before = (i || length) - 1;
				if (corners[i]) { targets.addCorner(p, line[i]); }
				if (i || closed && length > 2) { targets.addEdge(places[before], p, corners[before] && corners[i]); }
			});
		}
	}
}
