import type {LatLng, Map as LeafletMap} from 'leaflet';
import {earthRadius} from '../leaflet.ts';
import type {HandleKind, Measurements} from '../shapes/index.ts';
import type {Text} from '../text.ts';
import type {Entry} from '../tools/tool.ts';
import {Typed} from '../typed.ts';
import {languageOf, unitsOf, type Units, type UnitSystem} from '../units.ts';

/** What's known about a point that is being placed or moved, and about its shape. */
export interface Reading extends Measurements {
	/** The lengths of the edges at that point. */
	segment?: number[];
	/** Why it can't go there. This shows instead of the measurements. */
	problem?: string;
}

/** A measurement that can show while drawing and editing. `radius` stands for both radii of an ellipse or a sector too. */
export type MeasurementName = Exclude<keyof Reading, 'problem' | 'innerRadius' | 'outerRadius' | 'radiusX' | 'radiusY'>;

const all: MeasurementName[] = [
	'segment', 'length', 'width', 'height', 'radius', 'rotation', 'angle', 'direction', 'perimeter', 'area', 'position'
];

/** What to show next to a handle while it moves: only what changes then. */
export function readingAt(kind: HandleKind, {rotation, ...size}: Measurements, position: LatLng): Reading {
	switch (kind) {
		case 'rotate': return {rotation, direction: size.direction};
		case 'center': return {position};
		case 'corner': return {...size, position};
		default: return size;
	}
}

/** An element for a measurement, with its name and a place for its value. */
export function rowOf(name: string): {element: HTMLElement; value: HTMLElement} {
	const element = document.createElement('div'), title = document.createElement('span'), value = document.createElement('b');
	element.className = 'ldk-row';
	title.textContent = name;
	element.append(title, ' ', value);
	return {element, value};
}

/** A direction is never 360 degrees, also when it's rounded, because that's the same as 0. An angle can be. */
const wrap = (value: number) => value < 359.95 ? value : 0;

/** Decides which measurements to show, and puts them into words. */
export class Readout {
	readonly names: readonly MeasurementName[];
	/** Reads the numbers that people type. */
	typed: Typed;
	private chosen: UnitSystem | Partial<Units> = 'metric';
	private written: Units;

	constructor(private readonly map: LeafletMap, private readonly text: Text, names: boolean | readonly MeasurementName[]) {
		this.names = names === true ? all : names || [];
		this.written = this.unitsOf('metric');
		this.typed = this.typedIn('metric');
	}

	get units(): UnitSystem | Partial<Units> { return this.chosen; }

	set units(units: UnitSystem | Partial<Units>) {
		this.written = typeof units === 'string' ? this.unitsOf(units) : {...this.unitsOf('metric'), ...units};
		this.typed = this.typedIn(typeof units === 'string' ? units : 'metric');
		this.chosen = units;
	}

	private unitsOf(system: UnitSystem): Units {
		const {map} = this;
		return unitsOf(system, !earthRadius(map), languageOf(map.getContainer()));
	}

	private typedIn(system: UnitSystem): Typed {
		const {map} = this;
		return new Typed(system, !earthRadius(map), languageOf(map.getContainer()));
	}

	/** Whether to show something about the selected shape. What an app has added shows too, unless there's nothing at all. */
	shows(name: string): boolean {
		const {names} = this;
		return names.length > 0 && ((names as readonly string[]).includes(name) || !(all as string[]).includes(name));
	}

	/** The value of a field like the other measurements, such as "1.25 km". */
	shortly({name, unit, value}: Entry): string {
		const {map, typed, written} = this;
		if (value === undefined) { return ''; }
		if (typeof value !== 'number') { return written.position(map.wrapLatLng(value)); }
		return unit === 'length' ? written.length(value) : unit === 'angle' ? written.angle(name === 'angle' ? value : wrap(value)) :
			typed.write(value, unit);
	}

	/** The value of a field for changing it, such as "1250.5 m". */
	exactly({unit, value}: Entry): string {
		return value === undefined ? '' : this.typed.write(typeof value === 'number' ? value : this.map.wrapLatLng(value), unit);
	}

	/** Each measurement with its value, such as "area" and "1.25 km²". */
	lines(reading: Reading): {name: MeasurementName; value: string}[] {
		return this.names.flatMap(name => {
			const value = this.write(name, reading);
			return value ? [{name, value}] : [];
		});
	}

	/** The measurements as one text, such as "Length 1.25 km, Direction 90°". */
	words(reading: Reading): string { return this.lines(reading).map(({name, value}) => `${this.text[name]} ${value}`).join(', '); }

	/** An element for each measurement, or one with the problem. */
	rows(reading: Reading): HTMLElement[] {
		if (reading.problem) {
			const row = document.createElement('div');
			row.className = 'ldk-problem';
			row.textContent = reading.problem;
			return [row];
		}
		return this.lines(reading).map(({name, value}) => {
			const row = rowOf(this.text[name]);
			row.value.textContent = value;
			return row.element;
		});
	}

	private write(name: MeasurementName, reading: Reading): string | undefined {
		const {map, written} = this, {direction, innerRadius, outerRadius, position, radiusX, radiusY, rotation, segment} = reading;
		const both = (values: (number | undefined)[] = [], unit: 'length' | 'angle' = 'length') =>
			values.flatMap(value => value === undefined ? [] : written[unit](value)).join(' · ');
		switch (name) {
			case 'segment': return both(segment);
			case 'direction': return both(direction?.map(wrap), 'angle');
			case 'rotation': return both([rotation && wrap(rotation)], 'angle');
			case 'angle': return both([reading.angle], 'angle');
			case 'radius': return both([
				reading.radius, innerRadius || undefined, outerRadius, radiusX, radiusX === radiusY ? undefined : radiusY
			]);
			case 'position': return position && written.position(map.wrapLatLng(position));
			case 'area': return reading.area === undefined ? undefined : written.area(reading.area);
			default: return both([reading[name]]);
		}
	}
}
