import * as L from 'leaflet';
import type {ControlPosition, FeatureGroup, Map as LeafletMap, PathOptions} from 'leaflet';
import {DrawToolbar, type Draw, type DrawOptions, type ShapeName, type ToolbarAction, type ToolName} from '../index.ts';
import {features, type Feature, type FeatureOptions} from './draw.ts';
import {drawingOn, type Drawing, type Starter} from './drawing.ts';
import {Delete, Edit} from './edit.ts';
import {layerTypes, shapeNames, type LayerType} from './events.ts';
import {buttonText} from './local.ts';

/** The tools to offer, with their options. The default is all of them, and `false` leaves one out. */
export type DrawToolOptions = {[type in LayerType]?: FeatureOptions | boolean | null};

export interface DrawControlOptions {
	position?: ControlPosition;
	draw?: DrawToolOptions | boolean | null;
	edit?: false | null | {
		/** The app's group of shapes, which people can change. */
		featureGroup: FeatureGroup;
		/** `false` if shapes can't be edited. The style is for the selected shape. */
		edit?: false | null | {selectedPathOptions?: PathOptions & {maintainColor?: boolean}; [name: string]: unknown};
		/** `false` if shapes can't be deleted. */
		remove?: boolean | object | null;
		/** `{allowIntersection: false}` if edges can't cross when people edit a shape. */
		poly?: {allowIntersection?: boolean; [name: string]: unknown} | null;
	};
	/** More options, which leaflet-draw doesn't have: those of `Draw`, such as `snap`, `measurements`, `units` and `text`. */
	drawkit?: DrawOptions;
}

/** leaflet-draw leaves out what's `undefined` too, if it's in the options. */
const isOn = <T extends object>(options: T, name: keyof T) => !(name in options) || !!options[name];

/** The control of leaflet-draw, `L.Control.Draw`, with our toolbar. */
export class DrawControl extends DrawToolbar {
	/** @internal */
	readonly group: FeatureGroup | undefined;
	/** @internal */
	readonly canEdit: boolean;
	/** @internal */
	readonly canRemove: boolean;
	/** @internal */
	readonly selectedStyle: PathOptions | null;
	/** @internal */
	readonly isStrict: boolean;
	/** Many apps start a tool with `control._toolbars.draw._modes.polygon.handler.enable()`. @internal */
	readonly _toolbars: {[name in 'draw' | 'edit']?: {_modes: {[type: string]: {handler: Feature | Edit | Delete}}}} = {};
	private readonly given: DrawOptions | undefined;
	private readonly features = new Map<ToolName, Feature>();
	private readonly modes: (Edit | Delete)[] = [];
	/** The button that deletes the shapes people click on, if they can't be selected. */
	private readonly eraser: Delete | null = null;

	constructor(options: DrawControlOptions = {}) {
		const {draw = {}, drawkit, edit = false, position = 'topleft'} = options;
		const tools = typeof draw === 'object' && draw || {}, types = draw ? layerTypes.filter(type => isOn(tools, type)) : [];
		if (edit && !(edit.featureGroup instanceof L.FeatureGroup)) {
			throw new Error('`edit.featureGroup` has to be an `L.FeatureGroup`. It has the shapes that people can change.');
		}
		const canEdit = !!edit && isOn(edit, 'edit'), canRemove = !!edit && isOn(edit, 'remove');
		const actions: ToolbarAction[] = canRemove ? ['undo', 'redo', 'remove'] : ['undo', 'redo'];
		const all = {position, draw, edit, tools: types.map((type): ShapeName => shapeNames[type]), actions};
		super(undefined as unknown as Draw, all); // there's none before it's on a map

		this.given = drawkit;
		this.canEdit = canEdit;
		this.canRemove = canRemove;
		this.group = edit ? edit.featureGroup : undefined;
		this.isStrict = !!edit && edit.poly?.allowIntersection === false;
		const {maintainColor = false, fill: _, ...style} = edit && edit.edit && edit.edit.selectedPathOptions || {};
		if (maintainColor) {
			delete style.color;
			delete style.fillColor;
		}
		this.selectedStyle = Object.keys(style).length ? style : null;

		const noMap = undefined as unknown as LeafletMap;
		for (const type of types) {
			const given = tools[type];
			this.features.set(shapeNames[type], new features[type](noMap, typeof given === 'object' ? given : {}));
		}
		if (edit) {
			if (canEdit) { this.modes.push(new Edit(noMap, edit)); }
			if (canRemove) { this.modes.push(new Delete(noMap, edit)); }
			if (canRemove && !canEdit) { this.eraser = new Delete(noMap, edit, true); }
		}
		const modesOf = (handlers: Iterable<Feature | Edit | Delete>) =>
			({_modes: Object.fromEntries([...handlers].map(handler => [handler.type, {handler}]))});
		if (draw) { this._toolbars.draw = modesOf(this.features.values()); }
		if (edit) { this._toolbars.edit = modesOf(this.modes); }
	}

	/**
	 * The drawing with everything that leaflet-draw doesn't have: more shapes, `undo`, `units`, GeoJSON and so on. It's there
	 * while the control is on a map.
	 */
	get drawing(): Draw { return this.draw; }

	override onAdd(map: LeafletMap): HTMLElement {
		for (const handler of [...this.features.values(), ...this.modes, ...this.eraser ? [this.eraser] : []]) { handler.map = map; }
		const drawing = drawingOn(map, this.group, this.given);
		this.draw = drawing;
		drawing.attach(this);
		return super.onAdd(map);
	}

	override onRemove(): void {
		for (const mode of [...this.modes, this.eraser]) { mode?.disable(); }
		super.onRemove();
		(this.draw as Drawing).detach(this);
	}

	/** Changes the options of tools: `control.setDrawingOptions({rectangle: {shapeOptions: {color: 'red'}}})`. */
	setDrawingOptions(options: DrawToolOptions): void {
		for (const type of layerTypes) {
			const given = options[type];
			if (given && typeof given === 'object') { this.features.get(shapeNames[type])?.setOptions(given); }
		}
	}

	/** @internal */
	starterFor(tool: ToolName): Starter | undefined { return this.features.get(tool); }

	/** @internal */
	protected override labelFor(shape: ShapeName): string {
		const type = layerTypes.find(name => shapeNames[name] === shape);
		return type && buttonText(type) || super.labelFor(shape);
	}

	/** @internal */
	protected override optionsFor(name: ToolbarAction): ReturnType<DrawToolbar['optionsFor']> {
		const options = super.optionsFor(name), {draw, eraser} = this;
		return name !== 'remove' || !eraser ? options : {
			...options,
			visible: () => true,
			enabled: () => eraser.enabled() || draw.shapes.getLayers().length > 0,
			pressed: () => eraser.enabled(),
			run: () => { if (eraser.enabled()) { eraser.disable(); } else { eraser.enable(); } }
		};
	}
}
