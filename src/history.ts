import type {Layer} from 'leaflet';
import type {Form} from './geo/points.ts';

/** A change to one shape. A form is `null` when the shape wasn't there, so this also describes adding and removing. */
export interface Change {
	layer: Layer;
	before: Form | null;
	after: Form | null;
}

/** Undo and redo. A step is a list of changes that happened together. */
export class History {
	private done: Change[][] = [];
	private undone: Change[][] = [];

	constructor(private readonly limit: number) {}

	get canUndo(): boolean { return this.done.length > 0; }
	get canRedo(): boolean { return this.undone.length > 0; }

	add(step: Change[]): void {
		this.done.push(step);
		if (this.done.length > this.limit) { this.done.shift(); }
		this.undone = [];
	}

	/** Returns the changes to make to go one step back. */
	undo(): Change[] | undefined {
		const step = this.done.pop();
		if (step) { this.undone.push(step); }
		return step?.map(({layer, before, after}) => ({layer, before: after, after: before})).reverse();
	}

	/** Returns the changes to make to go one step forward again. */
	redo(): Change[] | undefined {
		const step = this.undone.pop();
		if (step) { this.done.push(step); }
		return step;
	}

	clear(): void {
		this.done = [];
		this.undone = [];
	}
}
