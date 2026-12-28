import type {ShapeName} from '../index.ts';

/** The events of leaflet-draw, which fire on the map. */
export const Event = {
	/** A shape was drawn: `{layer, layerType}`. The app adds it to its group. Undoing a removal fires this too. */
	CREATED: 'draw:created',
	/** Shapes were changed: `{layers}`. It fires after each change, and not only when people press a save button. */
	EDITED: 'draw:edited',
	/** Shapes were removed: `{layers}`. */
	DELETED: 'draw:deleted',
	DRAWSTART: 'draw:drawstart',
	DRAWSTOP: 'draw:drawstop',
	DRAWVERTEX: 'draw:drawvertex',
	EDITSTART: 'draw:editstart',
	EDITMOVE: 'draw:editmove',
	EDITRESIZE: 'draw:editresize',
	EDITVERTEX: 'draw:editvertex',
	EDITSTOP: 'draw:editstop',
	DELETESTART: 'draw:deletestart',
	DELETESTOP: 'draw:deletestop',
	/** Never fires: the toolbar has nothing that opens. */
	TOOLBAROPENED: 'draw:toolbaropened',
	/** Never fires. */
	TOOLBARCLOSED: 'draw:toolbarclosed',
	/** Never fires: a right click on a point removes it. */
	MARKERCONTEXT: 'draw:markercontext'
} as const;

/** The types of shapes in leaflet-draw, and what they're called here. */
export const shapeNames = {
	polyline: 'line', polygon: 'polygon', rectangle: 'rectangle', circle: 'circle', marker: 'marker', circlemarker: 'circleMarker'
} as const satisfies {[layerType: string]: ShapeName};

export type LayerType = keyof typeof shapeNames;

export const layerTypes = Object.keys(shapeNames) as LayerType[];

/** The name that leaflet-draw has for a shape. Shapes that it doesn't know keep theirs. */
export const layerTypeOf = (name: string): string => layerTypes.find(type => shapeNames[type] === name) ?? name;

/** Fires an event on a map or a layer. Leaflet's types only know its own events. */
export function tell(target: object, type: string, data: object = {}): void {
	(target as {fire(type: string, data: object): void}).fire(type, data);
}
