import {describe, expect, test} from 'vitest';
import {Typed} from '../../src/typed.ts';

const english = new Typed('metric', false, 'en'), german = new Typed('metric', false, 'de');

describe('lengths', () => {
	test.each([
		['500', 500], ['500 m', 500], ['500m', 500], ['0.5 km', 500], ['.5km', 500], ['1,250', 1250], ['1,250.5', 1250.5],
		['1.250,5', 1250.5], ['1,5', 1.5], ['0,250', 0.25], ['1 250', 1250], ['1\u202f250.5 m', 1250.5], ['1,234,567', 1234567],
		['100 ft', 30.48], ['100\'', 30.48], ['10 yd', 9.144], ['1 mi', 1609.344], ['1 NM', 1852], ['2 nmi', 3704], ['25 cm', 0.25],
		['5.', 5], ['+5', 5], ['-5', -5], ['−5', -5], ['500 M', 500]
	])('"%s" is %d m', (text, meters) => { expect(english.read(text, 'length')).toBeCloseTo(meters, 9); });

	test.each(['', 'm', 'abc', '5 apples', '5 m 3', '1.2.3,4,5', '--5', '5e3', '.', ','])('"%s" is no length', text => {
		expect(english.read(text, 'length')).toBeUndefined();
	});

	test('a single sign means what it does in the language of the page', () => {
		expect([english.read('1.250', 'length'), german.read('1.250', 'length')]).toEqual([1.25, 1250]);
		expect([english.read('1,250', 'length'), german.read('1,250', 'length')]).toEqual([1250, 1.25]);
		expect(german.read('1250,5 m', 'length')).toBe(1250.5);
		expect(new Typed('metric', false, 'fr').read('1 250,5 m', 'length')).toBe(1250.5);
		expect(new Typed('metric', false, 'de-CH').read('1’250.5 m', 'length')).toBe(1250.5);
	});

	test('digits of other scripts', () => {
		expect(new Typed('metric', false, 'fa').read('۱۲۵۰٫۵', 'length')).toBe(1250.5);
		expect(new Typed('metric', false, 'mr').read('५००', 'length')).toBe(500);
	});

	test('a number without a unit is in the unit of the system', () => {
		expect(new Typed('imperial', false, 'en').read('100', 'length')).toBeCloseTo(30.48);
		expect(new Typed('nautical', false, 'en').read('2', 'length')).toBe(3704);
		expect(new Typed('nautical', false, 'en').read('200 m', 'length')).toBe(200);
	});

	test('nothing is larger than the earth', () => {
		expect([english.read('20000 km', 'length'), english.read('20100 km', 'length')]).toEqual([2e7, undefined]);
		expect(new Typed('metric', true, 'en').read('99999999', 'length')).toBe(99_999_999);
	});

	test('a flat map has no units', () => {
		const flat = new Typed('imperial', true, 'en');
		expect([flat.read('100', 'length'), flat.read('100 m', 'length')]).toEqual([100, undefined]);
		expect(flat.write(12.3456, 'length')).toBe('12.346');
	});

	test('writing', () => {
		expect(english.write(1250.12345, 'length')).toBe('1250.123 m');
		expect(german.write(1250.5, 'length')).toBe('1250,5 m');
		expect(new Typed('imperial', false, 'en').write(30.48, 'length')).toBe('100 ft');
		expect(new Typed('nautical', false, 'en').write(926, 'length')).toBe('0.5 NM');
	});
});

describe('angles and plain numbers', () => {
	test.each([
		['30', 30], ['30°', 30], ['30.5 °', 30.5], ['30,5', 30.5], ['-15', -15], ['30° 15\'', 30.25], ['30°15′30″', 30.258333333], ['30º', 30]
	])('"%s" is %d degrees', (text, angle) => { expect(english.read(text, 'angle')).toBeCloseTo(angle, 6); });

	test.each(['', '°', '30 m', '30° 75\'', 'north'])('"%s" is no angle', text => { expect(english.read(text, 'angle')).toBeUndefined(); });

	test('plain numbers have no unit', () => {
		expect([english.read('12', 'number'), english.read('12 m', 'number')]).toEqual([12, undefined]);
		expect([english.write(12.5, 'number'), english.write(30.25, 'angle')]).toEqual(['12.5', '30.25°']);
	});
});

describe('positions', () => {
	const istanbul = {lat: 41.01, lng: 28.97};
	test.each([
		['41.01, 28.97', istanbul], ['41.01 28.97', istanbul], ['41.01;28.97', istanbul], ['41,01 28,97', istanbul],
		['41,01; 28,97', istanbul], ['41,01, 28,97', istanbul], ['41.01N 28.97E', istanbul], ['N41.01 E28.97', istanbul],
		['28.97°E, 41.01°N', istanbul], ['41°0\'36"N 28°58\'12"E', istanbul], ['41°0\'36"N28°58\'12"E', istanbul],
		['41° 0.6\' N, 28° 58.2\' E', istanbul], ['41° 0′ 36″, 28° 58′ 12″', istanbul], ['41, 28', {lat: 41, lng: 28}],
		['-33.86, 151.2', {lat: -33.86, lng: 151.2}], ['33.86 s 151.2 e', {lat: -33.86, lng: 151.2}], ['0°30\'S 1°W', {lat: -0.5, lng: -1}],
		['-0°30\', 0', {lat: -0.5, lng: 0}]
	])('"%s"', (text, {lat, lng}) => {
		const place = english.read(text, 'position') as typeof istanbul;
		expect(place.lat).toBeCloseTo(lat, 9);
		expect(place.lng).toBeCloseTo(lng, 9);
	});

	test.each(['', '41', '4128', '41.01', '41.01,', '95, 20', '41N 28N', 'N41 28E', '-41S 28E', '41 28 30', 'here'])('"%s" is none', text => {
		expect(english.read(text, 'position')).toBeUndefined();
	});

	test('a flat map has x first', () => {
		const flat = new Typed('metric', true, 'en');
		expect(flat.read('100, 250.5', 'position')).toEqual({lat: 250.5, lng: 100});
		expect(flat.read('-1000 2000', 'position')).toEqual({lat: 2000, lng: -1000});
		expect(flat.write({lat: 250.5, lng: 100}, 'position')).toBe('100, 250.5');
	});

	test('what it writes, it can read', () => {
		expect(german.write({lat: 41.0123456, lng: -28.97}, 'position')).toBe('41.0123456, -28.97');
		expect(german.read('41.0123456, -28.97', 'position')).toEqual({lat: 41.0123456, lng: -28.97});
	});
});
