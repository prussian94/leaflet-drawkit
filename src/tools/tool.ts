import type {LatLng, Layer} from 'leaflet';
import type {Form} from '../geo/points.ts';
import type {Mode} from '../input.ts';
import type {Rules} from '../rules.ts';
import type {Field, ShapeType, Step, ToolName} from '../shapes/index.ts';
import type {Reading} from '../ui/readout.ts';

/** What to draw. */
export interface Plan {
	/** The name of the tool. For a shape, that's the same as its type. */
	name: ToolName;
	shape: ShapeType;
	/** What to do first, if that's something else than usual. */
	hint?: string;
	/** The shapes that it changes, if some were selected. */
	marked: readonly Layer[];
	/** The options for the new layer. */
	options: Rules & object;
	/** The sizes in there, which people don't have to set. */
	given: object;
	/** What people have to set after placing the points. */
	steps: readonly Step[];
}

/** A number or a place that people can type while drawing. */
export interface Entry extends Omit<Field, 'value'> {
	/** What it is now. Missing if that depends on a pointer that isn't there. */
	value?: Field['value'];
	/** Whether someone typed it. Then it stays that way, wherever the pointer is. */
	isTyped: boolean;
}

/** What people have typed, by the names of the fields. */
export interface TypedValues { [name: string]: Field['value'] }

/** The field for where a point goes. `typed` is what someone typed, and `at` where the pointer would place it. */
export function positionEntry(typed: Field['value'] | undefined, at: LatLng | null | undefined): Entry {
	return {name: 'position', group: 'position', unit: 'position', value: typed ?? at ?? undefined, isTyped: !!typed};
}

/** A way of drawing. It's created when drawing starts and destroyed when it ends. */
export interface Tool extends Mode {
	/** What to do next, as the name of a text or the text itself. */
	readonly hint: string;
	/** What's drawn so far. */
	readonly form: Form;
	/** Whether people decide when the shape is complete. Otherwise, the last click does that. */
	readonly isOpen: boolean;
	/** Whether it's complete now, if that's for people to decide. */
	readonly canFinish: boolean;
	readonly canUndo: boolean;
	readonly canRedo: boolean;
	/** Whether people can draw a line by hand here. */
	readonly takesStrokes?: boolean;

	/** Measurements for the bar at the bottom of the map, if there's no mouse to show them next to. */
	readonly reading: Reading | null;

	/** What people can type now, if anything. */
	readonly fields: readonly Entry[];

	/** Gives a field a value, or lets the pointer decide again. Returns `false` if it can't have that value. */
	enter(name: string, value: Field['value'] | undefined): boolean;
	/** Goes on with what the fields say now, as a click would. */
	accept(): void;

	/** Does what a click at this place does, for apps. */
	place(latlng: LatLng): void;
	/** Takes back the last point. */
	undo(): void;
	redo(): void;
	/** For tools that work on shapes: chooses the next or the previous one with the arrow keys. */
	chooseNext?(by: number): void;
	/** Uses the shape that the arrow keys have chosen. Returns `false` if there's none. */
	choose?(): boolean;
	/** Removes everything the tool put on the map. */
	destroy(): void;
}
