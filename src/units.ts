import type {LatLng} from 'leaflet';

/** Turns measurements into text. A flat map, such as a floor plan, has its own units instead of meters. */
export interface Units {
	length(meters: number): string;
	area(squareMeters: number): string;
	/** Degrees, from 0 to 360. */
	angle(degrees: number): string;
	position(latlng: LatLng): string;
}

export type UnitSystem = 'metric' | 'imperial' | 'nautical';

type Table = [name: string, size: number][];

export const FOOT = 0.3048, YARD = 3 * FOOT, MILE = 5280 * FOOT, NAUTICAL_MILE = 1852;

/** The units of each system from large to small, with their size in meters or square meters. */
const systems: {[name in UnitSystem]: {length: Table; area: Table}} = {
	metric: {
		length: [['km', 1000], ['m', 1]],
		area: [['km²', 1000 ** 2], ['ha', 100 ** 2], ['m²', 1]]
	},
	imperial: {
		length: [['mi', MILE], ['ft', FOOT]],
		area: [['mi²', MILE ** 2], ['acres', MILE ** 2 / 640], ['ft²', FOOT ** 2]]
	},
	nautical: {
		length: [['NM', NAUTICAL_MILE], ['m', 1]],
		area: [['NM²', NAUTICAL_MILE ** 2], ['m²', 1]]
	}
};

const flat = {length: [['', 1]] as Table, area: [['', 1]] as Table};

/** Writes measurements the way a system and a language do. On a flat map, they're plain numbers. */
export function unitsOf(system: UnitSystem, isFlat: boolean, language?: string): Units {
	if (!Object.hasOwn(systems, system)) {
		throw new Error(`Unknown units "${system}". Known units: ${Object.keys(systems).join(', ')}.`);
	}
	const {length, area} = isFlat ? flat : systems[system];
	const [whole, one, two] = [0, 1, 2].map(digits =>
		new Intl.NumberFormat(language, {minimumFractionDigits: digits, maximumFractionDigits: digits}));

	/** Uses the largest unit that gives at least 1, and at least three digits: 1.25, 12.5, 125 or 1,250. */
	const write = (value: number, units: Table): string => {
		const amountOf = ([, size]: Table[number]) => Number((value / size).toPrecision(3)); // so that 999.6 m is 1.00 km
		const unit = units.find(u => amountOf(u) >= 1) ?? units[units.length - 1], amount = amountOf(unit);
		const format = !value ? whole : amount < 10 ? two : amount < 100 ? one : whole;
		return `${format.format(value / unit[1])} ${unit[0]}`.trimEnd();
	};
	return {
		length: meters => write(meters, length),
		area: squareMeters => write(squareMeters, area),
		angle: degrees => `${one.format(degrees)}°`,
		// always with dots, so that it can be pasted into other maps; five decimals are about a meter
		position: ({lat, lng}) => isFlat ? `${lng.toFixed(2)}, ${lat.toFixed(2)}` : `${lat.toFixed(5)}, ${lng.toFixed(5)}`
	};
}

/** The language of the page around an element, or nothing if the browser doesn't know it. */
export function languageOf(element: Element): string | undefined {
	const {lang} = element.closest<HTMLElement>('[lang]') ?? document.documentElement;
	try {
		return Intl.NumberFormat.supportedLocalesOf(lang)[0];
	} catch { // it isn't written correctly, such as `en_US`
		return undefined;
	}
}
