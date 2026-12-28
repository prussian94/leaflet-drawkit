// Reads the numbers that people type, and writes the ones that they can change.
import type {FieldUnit} from './shapes/index.ts';
import {FOOT, MILE, NAUTICAL_MILE, YARD, type UnitSystem} from './units.ts';

/** A place with normal numbers. On a flat map, `lng` is x and `lat` is y. */
export interface Place { lat: number; lng: number }

/** What people can type as a unit of length, in small letters. */
const LENGTHS: {[name: string]: number | undefined} = {
	mm: 0.001, cm: 0.01, m: 1, km: 1000, '\'': FOOT, ft: FOOT, yd: YARD, mi: MILE, nm: NAUTICAL_MILE, nmi: NAUTICAL_MILE
};
/** Half way around the earth, in meters. Nothing can be further away or larger. */
const HALF_WAY = 20_015_000;
/** The unit of a number without one. */
const BASE: {[name in UnitSystem]: string} = {metric: 'm', imperial: 'ft', nautical: 'NM'};

const NUMBER = '\\d+\\.?\\d*|\\.\\d+';
/** Degrees, and then minutes and seconds if there are any. */
const DEGREES = `([-+]?(?:${NUMBER}))\\s*°?(?:\\s*(${NUMBER})\\s*'(?:\\s*(${NUMBER})\\s*")?)?`;
const ANGLE = new RegExp(`^${DEGREES}$`);
/** Two of them with something in between, and with the letters of the directions before or after them. */
const POSITION = new RegExp(`^([NSEW]?)\\s*${DEGREES}\\s*(?:([NSEW])\\s*[,;]?|[,;]|\\s)\\s*([NSEW]?)\\s*${DEGREES}\\s*([NSEW]?)$`, 'i');

/** Typed numbers in the units of a system, and written the way a language does it. A flat map has no units. */
export class Typed {
	private readonly unit: string;
	private readonly digits: string[];
	private readonly decimal: string;
	private readonly group: string;

	constructor(system: UnitSystem, private readonly isFlat: boolean, private readonly language?: string) {
		this.unit = isFlat ? '' : BASE[system];
		const parts = new Intl.NumberFormat(language, {useGrouping: true}).formatToParts(-12345.6);
		this.decimal = parts.find(({type}) => type === 'decimal')?.value ?? '.';
		this.group = parts.find(({type}) => type === 'group')?.value ?? '';
		this.digits = Array.from({length: 10}, (_, i) => new Intl.NumberFormat(language).format(i));
	}

	/** The exact value for a field, such as "1250.5 m". */
	write(value: number | Place, unit: FieldUnit): string {
		if (typeof value !== 'number') {
			const {lat, lng} = value, digits = this.isFlat ? 3 : 7;
			return (this.isFlat ? [lng, lat] : [lat, lng]).map(n => `${Number(n.toFixed(digits))}`).join(', ');
		}
		const size = unit === 'length' && !this.isFlat ? LENGTHS[this.unit.toLowerCase()] ?? 1 : 1;
		const number = new Intl.NumberFormat(this.language, {useGrouping: false, maximumFractionDigits: size > 1000 ? 6 : 3}).format(value / size);
		return unit === 'length' ? `${number} ${this.unit}`.trimEnd() : unit === 'angle' ? `${number}°` : number;
	}

	/** What someone typed: meters, degrees, a plain number or a place. Returns nothing if it isn't that. */
	read(text: string, unit: FieldUnit): number | Place | undefined {
		const typed = this.clean(text);
		if (unit === 'position') { return this.place(typed) ?? this.place(typed.replace(/,(?=\d)/g, '.')); }
		if (unit === 'angle') {
			const angle = ANGLE.exec(this.plain(typed));
			return angle ? degreesOf(angle[1], angle[2], angle[3]) : undefined;
		}
		const [, amount, name] = /^(.*?)\s*([^\d.,\s]*)$/.exec(typed) ?? [], number = this.plain(amount ?? '');
		if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(number)) { return undefined; }
		if (unit === 'number' || this.isFlat) { return name ? undefined : Number(number); }
		const size = LENGTHS[(name || this.unit).toLowerCase()], meters = size && Number(number) * size;
		return meters && meters > HALF_WAY ? undefined : meters;
	}

	/** With normal digits and signs. Phones like to change some of them. */
	private clean(text: string): string {
		const digit = (c: string) => { const i = this.digits.indexOf(c); return i < 0 ? c : `${i}`; };
		return text.replace(/\p{Nd}/gu, digit).replace(/[−–]/g, '-').replace(/''|[″“”]/g, '"').replace(/[′‘’]/g, '\'').replace(/º/g, '°').trim();
	}

	/** A number with a dot for the decimals and nothing else in between. */
	private plain(number: string): string {
		const {decimal, group} = this, text = number.replace(/(\d)[\s'](?=\d{3}(?!\d))/g, '$1').replaceAll('٫', '.').replaceAll('٬', '');
		const signs = text.replace(/[^.,]/g, ''), last = signs.at(-1);
		if (!last) { return text; }
		const isMixed = signs.includes('.') && signs.includes(','), count = signs.split(last).length - 1;
		// a single sign is for the decimals, unless it's how this language writes thousands: 1,250 in English
		const isGroup = !isMixed && (count > 1 || last === group && last !== decimal && /^\D?[1-9]\d{0,2}[.,]\d{3}(\D|$)/.test(text));
		return isGroup ? text.replaceAll(last, '') : text.replaceAll(last === ',' ? '.' : ',', '').replace(last, '.');
	}

	private place(text: string): Place | undefined {
		const found = POSITION.exec(text);
		if (!found) { return undefined; }
		const [, before, d1, m1, s1, between, next, d2, m2, s2, after] = found.map(part => part && part.toUpperCase());
		// one letter each, both of them before the numbers or both of them after
		const letters = [before, between, next, after].filter(Boolean).join('');
		const a = degreesOf(d1, m1, s1), b = degreesOf(d2, m2, s2);
		if (a === undefined || b === undefined) { return undefined; }
		if (this.isFlat) { return letters || m1 || m2 ? undefined : {lat: b, lng: a}; }

		if (letters && (!/^([NS][EW]|[EW][NS])$/.test(letters) || !!before === !!after || a < 0 || b < 0)) { return undefined; }
		const [first, second] = [...letters].map(letter => 'SW'.includes(letter) ? -1 : 1), isSwapped = 'EW'.includes(letters[0] ?? ' ');
		const [x, y] = [a * (first ?? 1), b * (second ?? 1)], place = isSwapped ? {lat: y, lng: x} : {lat: x, lng: y};
		return Math.abs(place.lat) <= 90 && Math.abs(place.lng) <= 360 ? place : undefined;
	}
}

/** Degrees, minutes and seconds as one number. */
function degreesOf(degrees: string, minutes = '0', seconds = '0'): number | undefined {
	const [d, m, s] = [degrees, minutes, seconds].map(Number);
	return m < 60 && s < 60 ? (degrees.startsWith('-') ? -1 : 1) * (Math.abs(d) + m / 60 + s / 3600) : undefined;
}
