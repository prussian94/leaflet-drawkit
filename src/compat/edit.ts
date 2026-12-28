import * as L from 'leaflet';
import type {FeatureGroup, Layer, Map as LeafletMap} from 'leaflet';
import type {Form} from '../geo/points.ts';
import type {Change} from '../history.ts';
import {Emitter, onLayerClick} from '../leaflet.ts';
import {drawingOn, type Drawing, type EditedLayer} from './drawing.ts';
import {Event, tell} from './events.ts';

export interface EditOptions {
	/** The shapes to edit. The app adds it to the map. */
	featureGroup: FeatureGroup;
	[name: string]: unknown;
}

/** What both modes have in common. An app turns them on with its own buttons. */
abstract class Mode extends Emitter<{enabled: {handler: string}; disabled: {handler: string}}> {
	/** @internal */
	map: LeafletMap;
	abstract readonly type: string;
	/** @internal */
	abstract readonly canEdit: boolean;
	/** @internal */
	protected abstract readonly events: readonly [start: string, stop: string];
	/** @internal */
	protected readonly group: FeatureGroup;
	/** @internal */
	protected drawing: Drawing | null = null;
	/** The shapes that were changed since the last save, and how they were before. @internal */
	protected readonly changed = new Map<Layer, Form>();

	constructor(map: LeafletMap, {featureGroup}: EditOptions) {
		super();
		this.map = map;
		this.group = featureGroup;
		if (!(featureGroup instanceof L.FeatureGroup)) { throw new Error('`featureGroup` has to be an `L.FeatureGroup`.'); }
	}

	enable(): this {
		if (this.drawing || !this.group.getLayers().length) { return this; }
		const {map, type} = this, drawing = drawingOn(map, this.group);
		drawing.session?.disable();
		drawing.stop().select(null);
		tell(this, 'enabled', {handler: type});
		tell(map, this.events[0], {handler: type});
		this.drawing = drawing;
		drawing.session = this;
		return this;
	}

	/** Leaves this mode. What wasn't saved stays the way it is, and the app gets no event for it. */
	disable(): this {
		const {drawing, map, type} = this;
		if (!drawing) { return this; }
		drawing.select(null);
		this.drawing = null;
		if (drawing.session === this) { drawing.session = null; }
		this.changed.clear();
		tell(map, this.events[1], {handler: type});
		tell(this, 'disabled', {handler: type});
		return this;
	}

	enabled(): boolean { return !!this.drawing; }

	/** Tells the app about the changes since the last time. */
	abstract save(): void;

	/** Takes back the changes since the last time. */
	abstract revertLayers(): void;

	/** @internal */
	abstract take(step: Change[]): Change[];

	/** The changes to save now. After that, there are none. @internal */
	protected collect(): Map<Layer, Form> {
		const all = new Map(this.changed);
		this.changed.clear();
		return all;
	}
}

/** Edits shapes until the app calls `save` or `revertLayers`: `new L.EditToolbar.Edit(map, {featureGroup}).enable()`. */
export class Edit extends Mode {
	static readonly TYPE = 'edit';
	readonly type = 'edit';
	/** @internal */
	readonly canEdit = true;
	/** @internal */
	protected readonly events = [Event.EDITSTART, Event.EDITSTOP] as const;

	save(): void {
		this.drawing?.settle();
		const layers = [...this.collect().keys()].filter(layer => this.group.hasLayer(layer));
		for (const layer of layers) { (layer as EditedLayer).edited = false; }
		tell(this.map, Event.EDITED, {layers: new L.LayerGroup(layers)});
	}

	revertLayers(): void {
		const {drawing, group} = this;
		drawing?.settle();
		const all = [...this.collect()].filter(([layer]) => group.hasLayer(layer));
		if (!drawing || !all.length) { return; }
		drawing.commit(all.map(([layer, after]) => ({layer, before: drawing.formOf(layer), after})));
		this.changed.clear(); // that was a change too
		for (const [layer] of all) {
			(layer as EditedLayer).edited = false;
			tell(layer, 'revert-edited', {layer});
		}
	}

	/** @internal */
	take(step: Change[]): Change[] {
		return step.filter(({after, before, layer}) => {
			if (before && after && !this.changed.has(layer)) { this.changed.set(layer, before); }
			return !before || !after;
		});
	}
}

/** Deletes the shapes that people click on: `new L.EditToolbar.Delete(map, {featureGroup}).enable()`. */
export class Delete extends Mode {
	static readonly TYPE = 'remove';
	readonly type = 'remove';
	/** @internal */
	readonly canEdit = false;
	/** @internal */
	protected readonly events = [Event.DELETESTART, Event.DELETESTOP] as const;
	private stopListening: (() => void) | null = null;

	/** With `isDirect`, the app gets an event for each shape right away. That's for the button in the toolbar. @internal */
	constructor(map: LeafletMap, options: EditOptions, private readonly isDirect = false) { super(map, options); }

	override enable(): this {
		super.enable();
		const {drawing, group} = this;
		if (drawing) {
			this.stopListening ??= onLayerClick(group, ({propagatedFrom: layer}) => {
				if (layer && group.hasLayer(layer)) { drawing.remove(layer); }
			});
		}
		return this;
	}

	override disable(): this {
		this.stopListening?.();
		this.stopListening = null;
		return super.disable();
	}

	removeAllLayers(): void {
		this.drawing?.clear();
		this.save();
	}

	save(): void { tell(this.map, Event.DELETED, {layers: new L.LayerGroup([...this.collect().keys()])}); }

	revertLayers(): void {
		const all = [...this.collect()];
		if (!this.drawing || !all.length) { return; }
		this.drawing.commit(all.map(([layer, after]) => ({layer, before: null, after})));
		for (const [layer] of all) { tell(layer, 'revert-deleted', {layer}); }
	}

	/** @internal */
	take(step: Change[]): Change[] {
		for (const {after, before, layer} of step) {
			if (!before) { this.changed.delete(layer); } else if (!after) { this.changed.set(layer, before); }
		}
		if (this.isDirect) { return step; }
		return step.filter(({after, before}) => before && after);
	}
}
