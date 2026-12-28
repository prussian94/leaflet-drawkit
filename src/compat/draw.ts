import type {CircleMarkerOptions, DivIcon, Icon, LatLng, Map as LeafletMap, PathOptions} from 'leaflet';
import type {ToolName, UnitSystem} from '../index.ts';
import {Emitter} from '../leaflet.ts';
import {drawingOn, findDrawing, type Drawing} from './drawing.ts';
import {shapeNames, type LayerType} from './events.ts';

export {Event} from './events.ts';

/** How shapes look in leaflet-draw. */
const STYLE = {color: '#3388ff', weight: 4, opacity: 0.5, fillOpacity: 0.2};

/** The options of a tool that have an effect. leaflet-draw has more, and those can stay in the code of an app. */
export interface FeatureOptions {
	shapeOptions?: PathOptions;
	/** Goes on with the next shape when one is done. */
	repeatMode?: boolean;
	/** For lines and polygons. With `false`, edges can't cross, also when people edit the shape later. */
	allowIntersection?: boolean;
	/** For lines and polygons: the drawing is done with this many points. */
	maxPoints?: number;
	/** For markers. */
	icon?: Icon | DivIcon;
	/** The units of the measurements: metric, feet (`metric: false`) or nautical miles (`feet: false, nautic: true` as well). */
	metric?: boolean | string | string[];
	feet?: boolean;
	nautic?: boolean;
	[name: string]: unknown;
}

/** A drawing tool that an app starts by itself: `new L.Draw.Polygon(map, options).enable()`. */
export abstract class Feature extends Emitter<{enabled: {handler: string}; disabled: {handler: string}}> {
	options: FeatureOptions;

	/** @internal */
	map: LeafletMap;

	constructor(map: LeafletMap, options?: FeatureOptions | null, readonly type: LayerType = 'polyline') {
		super();
		this.map = map;
		this.options = {...options};
	}

	setOptions(options: FeatureOptions): void {
		const shapeOptions = {...this.options.shapeOptions, ...options.shapeOptions};
		this.options = {...this.options, ...options, shapeOptions};
	}

	enable(): this {
		if (!this.active) { drawingOn(this.map).startFor(this); }
		return this;
	}

	/** Leaves the tool. What people have drawn so far is gone. */
	disable(): this {
		this.active?.stop();
		return this;
	}

	enabled(): boolean { return !!this.active; }

	/** The drawing, while people draw with this tool. @internal */
	protected get active(): Drawing | undefined {
		const drawing = findDrawing(this.map);
		return drawing?.isUsedBy(this) ? drawing : undefined;
	}

	/** @internal */
	get tool(): ToolName { return shapeNames[this.type]; }

	/** @internal */
	get repeats(): boolean { return !!this.options.repeatMode; }

	/** @internal */
	get units(): UnitSystem {
		const {feet = true, metric = true, nautic} = this.options;
		return metric ? 'metric' : !feet && nautic ? 'nautical' : 'imperial';
	}

	/** @internal */
	get style(): object { return {...STYLE, ...this.options.shapeOptions}; }
}

export class Polyline extends Feature {
	static readonly TYPE: LayerType = 'polyline';

	constructor(map: LeafletMap, options?: FeatureOptions | null, type: LayerType = 'polyline') { super(map, options, type); }

	/** @internal */
	override get style(): object {
		const {allowIntersection = true, maxPoints} = this.options;
		return {...super.style, ...allowIntersection ? {} : {allowSelfIntersection: false}, ...maxPoints ? {maxPoints} : {}};
	}

	addVertex(latlng: LatLng): void { this.active?.addPoint(latlng); }

	deleteLastVertex(): void { this.active?.drawing?.undo(); }

	/** Finishes the shape, if it has enough points. */
	completeShape(): void { this.active?.finish(); }
}

export class Polygon extends Polyline {
	static override readonly TYPE: LayerType = 'polygon';
	constructor(map: LeafletMap, options?: FeatureOptions | null) { super(map, options, 'polygon'); }
}

export class Rectangle extends Feature {
	static readonly TYPE: LayerType = 'rectangle';
	constructor(map: LeafletMap, options?: FeatureOptions | null) { super(map, options, 'rectangle'); }
}

export class Circle extends Feature {
	static readonly TYPE: LayerType = 'circle';
	constructor(map: LeafletMap, options?: FeatureOptions | null) { super(map, options, 'circle'); }
}

export class Marker extends Feature {
	static readonly TYPE: LayerType = 'marker';
	constructor(map: LeafletMap, options?: FeatureOptions | null) { super(map, options, 'marker'); }

	/** @internal */
	override get style(): object { return this.options.icon ? {icon: this.options.icon} : {}; }
}

/** Its style is in the options themselves: `new L.Draw.CircleMarker(map, {color: 'red', radius: 5})`. */
export class CircleMarker extends Feature {
	static readonly TYPE: LayerType = 'circlemarker';
	constructor(map: LeafletMap, options?: FeatureOptions & CircleMarkerOptions | null) { super(map, options, 'circlemarker'); }

	/** @internal */
	override get style(): object {
		const {feet: _feet, icon: _icon, metric: _metric, nautic: _nautic, repeatMode: _repeat, shapeOptions, ...style} = this.options;
		return {...STYLE, ...style, ...shapeOptions};
	}
}

/** The tool for each type of shape. */
export const features: {[type in LayerType]: new (map: LeafletMap, options?: FeatureOptions | null) => Feature} = {
	polyline: Polyline, polygon: Polygon, rectangle: Rectangle, circle: Circle, marker: Marker, circlemarker: CircleMarker
};
