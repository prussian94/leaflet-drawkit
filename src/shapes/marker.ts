import * as L from 'leaflet';
import type {LatLng, Layer, Marker} from 'leaflet';
import {shiftPoints, type ShapeType} from './shape.ts';

/** Leaflet's markers and circle markers have the same methods for their place. */
const point: Omit<ShapeType, 'type' | 'is' | 'create' | 'read'> = {
	tool: 'point',
	closed: false,
	edges: false,
	minPoints: 1,
	point: 'corner',
	start: ([points]) => ({points}),
	getForm: (layer: Layer) => ({points: (layer as Marker).getLatLng()}),
	setForm: (layer, {points}) => { (layer as Marker).setLatLng(points as LatLng); },
	measure: ({points}) => ({position: points as LatLng}),
	onScreen: (layer, map) => {
		const parts = [[map.latLngToLayerPoint((layer as Marker).getLatLng())]];
		return {outline: parts, closed: false, handles: parts};
	},
	move: ({points}, corner, {lat, lng}) => ({form: {points: new L.LatLng(lat, lng, (points as LatLng).alt)}, corner}),
	shift: shiftPoints
};

export const marker: ShapeType = {
	...point,
	type: 'marker',
	is: layer => layer instanceof L.Marker,
	create: ({points}, options) => new L.Marker(points as LatLng, options),
	read: (geometry, points) => geometry === 'Point' && !Array.isArray(points) ? {points} : undefined
};

/** A dot that has the same size at every zoom. Its radius is in pixels, and part of its style. */
export const circleMarker: ShapeType = {
	...point,
	type: 'circleMarker',
	is: layer => layer instanceof L.CircleMarker,
	create: ({points}, options) => new L.CircleMarker(points as LatLng, {...options}),
	save: () => ({}),
	read: (geometry, points, saved, map) => saved?.type === 'circleMarker' ? marker.read(geometry, points, saved, map) : undefined
};
