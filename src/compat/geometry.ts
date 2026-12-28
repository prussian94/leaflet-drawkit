import type {LatLng} from 'leaflet';
import {drawLocal} from './local.ts';

/** How many digits to show after the dot, for each unit. */
export type Precision = {[unit in 'km' | 'ha' | 'm' | 'mi' | 'ac' | 'yd' | 'ft' | 'nm']?: number};

const digits: Required<Precision> = {km: 2, ha: 2, m: 0, mi: 2, ac: 2, yd: 0, ft: 0, nm: 2};

const RADIUS = 6378137, SQUARE_YARD = 0.836127, YARDS = 1.09361;

const radians = (degrees: number) => degrees * Math.PI / 180;

/** The functions that apps use to show sizes the way leaflet-draw does. The labels on the map have their own units. */
export const GeometryUtil = {
	/** The area inside of a ring of points, in square meters. */
	geodesicArea(latlngs: readonly LatLng[]): number {
		const parts = latlngs.map(({lat, lng}, i) => {
			const next = latlngs[(i + 1) % latlngs.length];
			return radians(next.lng - lng) * (2 + Math.sin(radians(lat)) + Math.sin(radians(next.lat)));
		});
		return latlngs.length > 2 ? Math.abs(parts.reduce((sum, part) => sum + part) * RADIUS ** 2 / 2) : 0;
	},

	formattedNumber(value: number | string, precision?: number): string {
		const {thousands, decimal = '.'} = (drawLocal as {format?: Format}).format?.numeric?.delimiters ?? {};
		const [whole, rest] = Number(value).toFixed(precision).split('.');
		const start = thousands ? whole.replace(/(\d)(?=(\d{3})+(?!\d))/g, (_, digit: string) => digit + thousands) : whole;
		return rest ? start + decimal + rest : start;
	},

	/** `isMetric` can also say which units to use: `['km', 'ha', 'm']`. */
	readableArea(area: number, isMetric: boolean | string | readonly string[] = true, precision: Precision = {}): string {
		const places = {...digits, ...precision}, write = GeometryUtil.formattedNumber;
		if (isMetric) {
			const units = typeof isMetric === 'string' ? [isMetric] : isMetric === true ? ['ha', 'm'] : isMetric;
			if (area >= 1e6 && units.includes('km')) { return `${write(area / 1e6, places.km)} km²`; }
			return area >= 1e4 && units.includes('ha') ? `${write(area / 1e4, places.ha)} ha` : `${write(area, places.m)} m²`;
		}
		const yards = area / SQUARE_YARD;
		if (yards >= 1760 ** 2) { return `${write(yards / 1760 ** 2, places.mi)} mi²`; }
		return yards >= 4840 ? `${write(yards / 4840, places.ac)} acres` : `${write(yards, places.yd)} yd²`;
	},

	/** `isMetric` can also be the name of the units: `'metric'`, `'feet'`, `'nauticalMile'` or `'yards'`. */
	readableDistance(
		distance: number | string, isMetric: boolean | string = true, isFeet = false, isNauticalMile = false, precision: Precision = {}
	): string {
		const places = {...digits, ...precision}, write = GeometryUtil.formattedNumber, meters = Number(distance), yards = meters * YARDS;
		const units = typeof isMetric === 'string' ? isMetric || 'metric' : isMetric ? 'metric' :
			isFeet ? 'feet' : isNauticalMile ? 'nauticalMile' : 'yards';
		switch (units) {
			case 'metric': return meters > 1000 ? `${write(meters / 1000, places.km)} km` : `${write(meters, places.m)} m`;
			case 'feet': return `${write(yards * 3, places.ft)} ft`;
			case 'nauticalMile': return `${write(meters / 1852, places.nm)} nm`;
			default: return yards > 1760 ? `${write(yards / 1760, places.mi)} miles` : `${write(yards, places.yd)} yd`;
		}
	}
};

interface Format {numeric?: {delimiters?: {thousands?: string; decimal?: string}}}
