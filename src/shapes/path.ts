import * as L from 'leaflet';
import type {LatLng, Layer, Map as LeafletMap, Polyline} from 'leaflet';
import {areaOf, lengthOf} from '../geo/measure.ts';
import {mapNested, partsOf, type Points} from '../geo/points.ts';
import {earthRadius} from '../leaflet.ts';
import {shiftPoints, type OnScreen, type ShapeType} from './shape.ts';

/** Moves one of the points of a shape, or adds one. */
export const movePoint: ShapeType['move'] = ({points: old, ...sizes}, {part, index, middle}, {lat, lng}) => {
	const points = mapNested<LatLng, LatLng>(old, p => p), line = partsOf(points)[part];
	line.splice(index, middle ? 0 : 1, new L.LatLng(lat, lng, middle ? undefined : line[index].alt));
	return {form: {...sizes, points}, corner: {part, index}};
};

/** What all shapes have in common that are nothing else than their points. */
export const path = {
	tool: 'path',
	closed: false,
	edges: true,
	point: 'corner',
	start: points => ({points}),
	getForm: (layer: Layer) => ({points: (layer as Polyline).getLatLngs() as Points}),
	setForm: (layer, {points}) => { (layer as Polyline).setLatLngs(points as LatLng[]); },
	onScreen(this: ShapeType, layer: Layer, map: LeafletMap): OnScreen {
		const parts = partsOf(this.getForm(layer).points).map(part => part.map(p => map.latLngToLayerPoint(p)));
		return {outline: parts, closed: this.closed, handles: parts};
	},
	move: movePoint,
	shift: shiftPoints
} satisfies Partial<ShapeType>;

const distanceOn = (map: LeafletMap) => (a: LatLng, b: LatLng) => map.distance(a, b);

export const line: ShapeType = {
	...path,
	type: 'line',
	minPoints: 2,
	is: layer => layer instanceof L.Polyline && !(layer instanceof L.Polygon),
	create: ({points}, options) => new L.Polyline(points as LatLng[], options),
	measure: ({points}, map) => ({length: lengthOf(points, false, distanceOn(map))}),
	read: (geometry, points) => geometry === 'LineString' || geometry === 'MultiLineString' ? {points} : undefined
};

export const polygon: ShapeType = {
	...path,
	type: 'polygon',
	closed: true,
	minPoints: 3,
	is: layer => layer instanceof L.Polygon,
	create: ({points}, options) => new L.Polygon(points as LatLng[], options),
	measure: ({points}, map) => ({
		perimeter: lengthOf(points, true, distanceOn(map)),
		area: areaOf(points, earthRadius(map))
	}),
	read: (geometry, points) => geometry === 'Polygon' || geometry === 'MultiPolygon' ? {points} : undefined
};
