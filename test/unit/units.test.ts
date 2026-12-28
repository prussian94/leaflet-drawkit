import type {LatLng} from 'leaflet';
import {expect, test} from 'vitest';
import {unitsOf, type UnitSystem} from '../../src/units.ts';

const {length, area, position} = unitsOf('metric', false, 'en');

test.each([
	[0, '0 m'], [0.456, '0.46 m'], [9.994, '9.99 m'], [9.996, '10.0 m'], [24.53, '24.5 m'], [99.96, '100 m'],
	[245.4, '245 m'], [999.4, '999 m'], [999.6, '1.00 km'], [1254, '1.25 km'], [12_540, '12.5 km'], [1_254_321, '1,254 km']
])('a length of %d meters', (meters, text) => {
	expect(length(meters)).toBe(text);
});

test.each([
	[0, '0 m²'], [245, '245 m²'], [9_944, '9,944 m²'], [10_000, '1.00 ha'], [125_000, '12.5 ha'], [999_600, '1.00 km²'],
	[1_254_000, '1.25 km²'], [510e12, '510,000,000 km²']
])('an area of %d square meters', (squareMeters, text) => {
	expect(area(squareMeters)).toBe(text);
});

test.each<[UnitSystem, number, string, number, string]>([
	['imperial', 100, '328 ft', 1000, '10,764 ft²'],
	['imperial', 1609.344, '1.00 mi', 4046.86, '1.00 acres'],
	['imperial', 5000, '3.11 mi', 2_589_988.11, '1.00 mi²'],
	['nautical', 1000, '1,000 m', 1000, '1,000 m²'],
	['nautical', 1852, '1.00 NM', 3_429_904, '1.00 NM²']
])('%s units', (system, meters, lengthText, squareMeters, areaText) => {
	const units = unitsOf(system, false, 'en');
	expect([units.length(meters), units.area(squareMeters)]).toEqual([lengthText, areaText]);
});

test('numbers are written the way the language does, but positions always with dots', () => {
	const at = {lat: 41.0123456, lng: -28.9} as LatLng;
	expect(unitsOf('metric', false, 'de').length(1254)).toBe('1,25 km');
	expect(unitsOf('metric', false, 'tr').area(1_254_000_000)).toBe('1.254 km²');
	expect(unitsOf('metric', false, 'de').position(at)).toBe('41.01235, -28.90000');
	expect(position(at)).toBe('41.01235, -28.90000');
});

test('angles have one decimal', () => {
	const {angle} = unitsOf('metric', false, 'en');
	expect([0, 0.04, 35.24, 180, 360].map(angle)).toEqual(['0.0°', '0.0°', '35.2°', '180.0°', '360.0°']);
	expect(unitsOf('metric', true, 'de').angle(35.24)).toBe('35,2°');
});

test('a flat map has plain numbers, and x before y', () => {
	const units = unitsOf('metric', true, 'en');
	expect([units.length(12.54), units.length(1254), units.area(125_400)]).toEqual(['12.5', '1,254', '125,400']);
	expect(units.position({lat: 20, lng: 10.5} as LatLng)).toBe('10.50, 20.00');
});

test('says so if there are no such units', () => {
	expect(() => unitsOf('miles' as UnitSystem, false)).toThrow('Unknown units "miles". Known units: metric, imperial, nautical.');
});
