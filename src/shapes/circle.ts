import * as L from 'leaflet';
import type {Circle, LatLng} from 'leaflet';
import {arcOf} from '../geo/round.ts';
import {shapeFrom} from './define.ts';
import {radiusTo} from './sector.ts';
import type {ShapeType} from './shape.ts';

/** What a circle does. Leaflet draws an ellipse for it, and this outline is less than a pixel away from that one. */
const round = shapeFrom<{radius: number}>({
	type: 'circle',
	sizes: {radius: 1000},
	outline: ({points: [center], radius}, ground) =>
		arcOf(center, {radiusX: radius, radiusY: radius, rotation: 0, start: 0, end: 360}, ground).slice(1), // back at the start
	handles: [{
		name: ['edge', 'edge', 'edge', 'edge'],
		sets: 'radius',
		hint: 'circleEnd',
		at: ({points: [center], radius}, ground) => [90, 180, 270, 0].map(angle => ground.destination(center, radius, angle)),
		pull: ({points}, to, ground) => ({radius: radiusTo(points, to, ground)})
	}],
	measure({radius}, {radius: earth}) {
		if (!earth) { return {radius, perimeter: 2 * Math.PI * radius, area: Math.PI * radius ** 2}; }
		// on a globe, a large circle has less room than on paper
		const angle = radius / earth;
		return {radius, perimeter: 2 * Math.PI * earth * Math.sin(angle), area: 4 * Math.PI * (earth * Math.sin(angle / 2)) ** 2};
	}
});

/** The layer is Leaflet's own circle, so that apps can use it as one. */
export const circle: ShapeType = {
	...round,
	hint: 'circleStart',
	is: layer => layer instanceof L.Circle,
	create: ({points, radius}, options) => new L.Circle((points as LatLng[])[0], {...options, radius}),
	getForm: layer => ({points: [(layer as Circle).getLatLng()], radius: (layer as Circle).getRadius()}),
	setForm: (layer, {points, radius}) => { (layer as Circle).setRadius(radius).setLatLng((points as LatLng[])[0]); },
	read: (geometry, points, saved, map) => Number(saved?.radius) > 0 ? round.read(geometry, points, saved, map) : undefined
};
