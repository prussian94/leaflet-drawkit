import * as L from 'leaflet';
import type {Layer, Map as LeafletMap} from 'leaflet';
import {drawingOn, findDrawing} from './drawing.ts';

/** `layer.editing` makes a single shape editable, also without a control: `polygon.editing.enable()`. */
export class Editing {
	private isOn = false;

	constructor(private readonly layer: Layer) {}

	enable(): this {
		if (!this.isOn) {
			this.isOn = true;
			this.layer.on('add', this.apply, this);
			this.apply();
		}
		return this;
	}

	disable(): this {
		if (this.isOn) {
			this.isOn = false;
			this.layer.off('add', this.apply, this);
			if (this.map) { findDrawing(this.map)?.disable(this.layer); }
		}
		return this;
	}

	enabled(): boolean { return this.isOn; }

	private get map(): LeafletMap | undefined { return (this.layer as unknown as {_map?: LeafletMap})._map; }

	private apply(): void {
		if (this.map) { drawingOn(this.map).enable(this.layer); }
	}
}

const all = new WeakMap<Layer, Editing>();

/** Gives every shape its `editing`, also those that are on the map already. */
export function addEditing(): void {
	for (const {prototype} of [L.Path, L.Marker]) {
		Object.defineProperty(prototype, 'editing', {
			configurable: true,
			get(this: Layer) {
				const editing = all.get(this) ?? new Editing(this);
				all.set(this, editing);
				return editing;
			}
		});
	}
}
