// The only file that knows how Leaflet 1.9 and 2.0 differ.
import * as L from 'leaflet';
import type {Bounds, FeatureGroup, Handler, LatLng, Layer, Map as LeafletMap, Point} from 'leaflet';
import {partsOf, type Points} from './geo/points.ts';

const isLeaflet1 = L.version.startsWith('1.');

/** The parts of the map that are named differently in the two versions, or that Leaflet keeps to itself. */
interface VersionedMap {
	mouseEventToContainerPoint?(e: MouseEvent): Point; // 1.9
	pointerEventToContainerPoint?(e: MouseEvent): Point; // 2.0
	touchZoom?: Handler; // 1.9
	pinchZoom?: Handler; // 2.0
	tapHold?: Handler;
	dragging?: Handler & {_draggable?: Draggable};
}

interface Draggable {
	options: {clickTolerance: number};
	finishDrag(): void;
}

/** Where an event happened, in pixels from the top left corner of the map. */
export function eventPoint(map: LeafletMap, e: MouseEvent): Point {
	const m = map as unknown as VersionedMap;
	return (m.pointerEventToContainerPoint ? m.pointerEventToContainerPoint(e) : m.mouseEventToContainerPoint?.(e)) as Point;
}

/** Where a place is in the map pane. Leaflet 1.9 rounds that to whole pixels, and then small shapes would be at an angle. */
export function layerPoint(map: LeafletMap, latlng: LatLng): Point {
	return map.project(latlng).subtract(map.getPixelOrigin());
}

/**
 * Leaflet 1.9 draws lines from whole pixel to whole pixel, and curves don't look round then. With this method, a line or
 * polygon is drawn exactly, as in Leaflet 2.0.
 */
export const exactly = isLeaflet1 ? {
	_projectLatlngs(this: {_map: LeafletMap}, latlngs: Points, result: Point[][], bounds: Bounds): void {
		for (const line of partsOf(latlngs)) {
			const points = line.map(p => layerPoint(this._map, p));
			for (const p of points) { bounds.extend(p); }
			result.push(points);
		}
	}
} : {};

/** The radius of the Earth in meters. A flat map has none, such as a floor plan with Leaflet's simple CRS. */
export function earthRadius(map: LeafletMap): number | undefined {
	return (map.options.crs as {R?: number} | undefined)?.R;
}

/** Whether this is a normal web map. */
export function isWebMercator(map: LeafletMap): boolean {
	return map.options.crs?.code === 'EPSG:3857';
}

/** The same place in the copy of the world that people look at. Next to the date line, there are several on the screen. */
export function onScreenCopy(map: LeafletMap, {lat, lng}: {lat: number; lng: number}): LatLng {
	const [west, east] = (map.options.crs as {wrapLng?: [number, number]} | undefined)?.wrapLng ?? [0, 0], world = east - west;
	return new L.LatLng(lat, world ? lng + Math.round((map.getCenter().lng - lng) / world) * world : lng);
}

/** How a map turns places into points on a plane, and back. That's before zooming, and in its own units. */
export function projectionOf(map: LeafletMap): {project(latlng: LatLng): Point; unproject(point: Point): LatLng} {
	return map.options.crs as unknown as ReturnType<typeof projectionOf>;
}

/** Stops the map from reacting to a press that we are using. Returns a function that turns everything back on. */
export function holdMap(map: LeafletMap): () => void {
	const m = map as unknown as VersionedMap;
	const held = [map.dragging, m.pinchZoom ?? m.touchZoom, map.boxZoom, m.tapHold].filter(h => h?.enabled());
	for (const h of held) { h?.disable(); }
	return () => { for (const h of held) { h?.enable(); } };
}

/**
 * Sets how far a press can move before the map pans. Leaflet uses 3 px for everything, which is too little for
 * a finger: many taps would pan the map instead.
 */
export function setPanTolerance(map: LeafletMap, pixels: number): void {
	const draggable = (map as unknown as VersionedMap).dragging?._draggable;
	if (draggable) { draggable.options.clickTolerance = pixels; }
}

/**
 * Tells Leaflet that a press on the map is over. Leaflet 1.9 waits for another event for that, which comes later. If a tap has
 * removed the element under the pointer, that event doesn't reach the page any more. The map would go on moving with the mouse
 * then, or couldn't be moved with a finger.
 */
export function endPress(map: LeafletMap): void {
	if (isLeaflet1) { (map as unknown as VersionedMap).dragging?._draggable?.finishDrag(); }
}

/** Keeps presses, clicks and scrolling on our own buttons away from the map. */
export function shield(element: HTMLElement): void {
	L.DomEvent.disableClickPropagation(element);
	L.DomEvent.disableScrollPropagation(element);
	if (isLeaflet1) { // it takes two quick taps on buttons for a double tap on the map, unless they have this flag
		element.addEventListener('click', ({target}) => { Object.assign(target ?? {}, {_leaflet_disable_events: true}); });
	}
}

/** Calls `fn` for clicks on layers, and for the Enter key on markers. In Leaflet 2.0 that's a click too, but not in 1.9. */
export function onLayerClick(layers: FeatureGroup, fn: (e: LayerClick) => void): () => void {
	const onClick = (e: unknown) => { fn(e as LayerClick); };
	const onKey = (e: unknown) => { if ((e as LayerClick<KeyboardEvent>).originalEvent?.key === 'Enter') { fn(e as LayerClick); } };
	layers.on('click', onClick);
	if (isLeaflet1) { layers.on('keypress', onKey); }
	return () => {
		layers.off('click', onClick);
		if (isLeaflet1) { layers.off('keypress', onKey); }
	};
}

export interface LayerClick<E = UIEvent> {
	/** The layer that was clicked. */
	propagatedFrom?: Layer;
	/** Missing if a script made the click. */
	originalEvent?: E;
}

/** Leaflet's event methods, typed for our own events. */
export interface Events<E> {
	on<K extends keyof E>(type: K, fn: (e: E[K] & {type: K; target: unknown}) => void, context?: unknown): this;
	on(listeners: {[K in keyof E]?: (e: E[K]) => void}, context?: unknown): this;
	once<K extends keyof E>(type: K, fn: (e: E[K] & {type: K; target: unknown}) => void, context?: unknown): this;
	off<K extends keyof E>(type: K, fn?: (e: E[K] & {type: K; target: unknown}) => void, context?: unknown): this;
	off(listeners?: {[K in keyof E]?: (e: E[K]) => void}, context?: unknown): this;
	fire<K extends keyof E>(type: K, data?: E[K]): this;
	listens(type: keyof E): boolean;
}

/** Leaflet's `Evented`. The cast is needed because the two versions type its events in different ways. */
export const Emitter = L.Evented as unknown as new <E>() => Events<E>;
