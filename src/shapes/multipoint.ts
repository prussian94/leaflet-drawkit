import * as L from 'leaflet';
import type {LatLng, LatLngExpression, Marker, MarkerOptions} from 'leaflet';
import type {Feature, MultiPoint as Points} from 'geojson';
import {path} from './path.ts';
import type {ShapeType} from './shape.ts';

/** Several markers that are one shape. */
export class MultiPoint extends L.FeatureGroup {
	private readonly look: MarkerOptions;

	/** The options are for each marker. */
	constructor(latlngs: LatLngExpression[], options: MarkerOptions = {}) {
		super([], options);
		this.look = options;
		this.setLatLngs(latlngs);
	}

	getLatLngs(): LatLng[] { return (this.getLayers() as Marker[]).map(marker => marker.getLatLng()); }

	setLatLngs(latlngs: LatLngExpression[]): this {
		const markers = this.getLayers() as Marker[];
		latlngs.forEach((latlng, i) => {
			if (markers[i]) { markers[i].setLatLng(latlng); } else { this.addLayer(new L.Marker(latlng, this.look)); }
		});
		for (const marker of markers.slice(latlngs.length)) { this.removeLayer(marker); }
		return this;
	}

	toGeoJSON(precision?: number): Feature<Points> { return this.toMultiPoint(precision); }
}

export const multiPoint: ShapeType = {
	...path,
	type: 'multiPoint',
	edges: false,
	minPoints: 1,
	is: layer => layer instanceof MultiPoint,
	create: ({points}, options) => new MultiPoint(points as LatLng[], options),
	measure: () => ({}),
	read: (geometry, points) => geometry === 'MultiPoint' ? {points} : undefined
};
