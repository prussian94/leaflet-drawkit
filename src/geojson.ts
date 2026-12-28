import * as L from 'leaflet';
import type {Layer, Map as LeafletMap, Polyline} from 'leaflet';
import type {Feature, FeatureCollection, Geometry} from 'geojson';
import {DECIMALS, roundSizes, type Points} from './geo/points.ts';
import {hasEnoughPoints, readShape, shapeNames, shapeOf, type ShapeName} from './shapes/index.ts';

/**
 * A drawn shape as GeoJSON. It always has an id and properties. GeoJSON has no rectangles and circles, so what these are
 * is in the properties, as `shape`: `{type: 'circle', radius: 500}` for example.
 */
export type ShapeFeature = Feature<Geometry, {[name: string]: any}> & {id: string | number};

export interface ShapeCollection extends FeatureCollection<Geometry, {[name: string]: any}> {
	features: ShapeFeature[];
}

/** GeoJSON to load: a collection, a feature, a list of features or a plain geometry. */
export type ShapeData = FeatureCollection | Feature | Feature[] | Geometry;

type Coordinates = number[] | Coordinates[];

function toPoints(coordinates: Coordinates): Points {
	return typeof coordinates[0] === 'number' ?
		new L.LatLng(coordinates[1] as number, coordinates[0], coordinates[2] as number | undefined) :
		(coordinates as Coordinates[]).map(toPoints);
}

/** Where Leaflet keeps the feature that a layer was made from. Its `toGeoJSON` copies the id and properties from here. */
const stored = (layer: Layer) => layer as unknown as {feature?: Partial<ShapeFeature>};

/** Gives a layer an id and properties, unless it has them already. Then it notes what the geometry doesn't say. */
export function identify(layer: Layer): void {
	const feature = stored(layer).feature ??= {type: 'Feature'}, shape = shapeOf(layer);
	feature.id ??= newId();
	feature.properties ??= {};
	if (shape?.save) { feature.properties.shape = {type: shape.type, ...roundSizes(shape.save(shape.getForm(layer)))}; }
}

/** Gives a new layer the properties of the one that it was made from. */
export function inherit(layer: Layer, from: Layer): void {
	const {shape: _, ...properties} = stored(from).feature?.properties ?? {};
	stored(layer).feature = {type: 'Feature', properties: copyOf(properties) as object};
}

/** A copy that shares no lists or objects with the original. */
function copyOf(value: unknown): unknown {
	if (Array.isArray(value)) { return value.map(copyOf); }
	const isPlain = typeof value === 'object' && value && Object.getPrototypeOf(value) === Object.prototype;
	return isPlain ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, copyOf(item)])) : value;
}

/** A short random id. `crypto.randomUUID` isn't there on pages without HTTPS. */
function newId(): string {
	return Array.from(crypto.getRandomValues(new Uint8Array(10)), n => (n % 36).toString(36)).join('');
}

export function idOf(layer: Layer): string | number | undefined {
	return stored(layer).feature?.id;
}

export function featureOf(layer: Layer): ShapeFeature {
	identify(layer);
	const {id, properties, geometry} = (layer as Polyline).toGeoJSON(DECIMALS) as ShapeFeature;
	return {type: 'Feature', id, geometry, properties: {...properties}};
}

/** The same, but what people see is in the geometry: for other programs, which don't know about `shape`. */
export function outlineOf(layer: Layer, map: LeafletMap): ShapeFeature {
	const feature = featureOf(layer), shape = shapeOf(layer), outline = shape?.outline?.(shape.getForm(layer), map);
	if (!outline) { return feature; }
	const {closed, lines} = outline, {shape: _, ...properties} = feature.properties;
	const plain = closed ? new L.Polygon(lines) : new L.Polyline(lines.length > 1 ? lines : lines[0]);
	return {...feature, geometry: plain.toGeoJSON(DECIMALS).geometry, properties};
}

export function featuresOf(data: ShapeData): Feature[] {
	if (Array.isArray(data)) { return data; }
	if (data.type === 'FeatureCollection') { return data.features; }
	return [data.type === 'Feature' ? data : {type: 'Feature', geometry: data, properties: {}}];
}

/** Makes a layer from a feature. Returns nothing if there's no shape for its geometry. */
export function layerFrom(
	{id, geometry, properties: given}: Feature, map: LeafletMap, optionsFor: (type: ShapeName) => object | undefined
): Layer | undefined {
	if (!geometry || !('coordinates' in geometry)) { return undefined; }

	const properties = {...given};
	const layer = readShape(geometry.type, toPoints(geometry.coordinates), properties.shape, map, optionsFor);
	const shape = layer && shapeOf(layer);
	if (!shape || !hasEnoughPoints(layer, shape)) { return undefined; }

	// it may say that this is a rectangle, but it isn't one any more
	if (!shape.save && shapeNames.includes(properties.shape?.type)) { delete properties.shape; }
	stored(layer).feature = {type: 'Feature', id, properties};
	identify(layer);
	L.Util.stamp(layer); // Leaflet keeps layers in the order of this number, and a group of markers has got one already
	return layer;
}
