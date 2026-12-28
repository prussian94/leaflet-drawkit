import type {Layer, Map as LeafletMap} from 'leaflet';
import type {Geometry} from 'geojson';
import {partsOf, type Points} from '../geo/points.ts';
import type {XY} from '../geo/screen.ts';
import {arc} from './arc.ts';
import {arrow} from './arrow.ts';
import {circle} from './circle.ts';
import {corridor} from './corridor.ts';
import {shapeFrom, type ShapeClass, type ShapeDefinition, type Sizes} from './define.ts';
import {ellipse} from './ellipse.ts';
import {text} from './label.ts';
import {circleMarker, marker} from './marker.ts';
import {multiPoint} from './multipoint.ts';
import {orbit} from './orbit.ts';
import {line, polygon} from './path.ts';
import {rectangle} from './rectangle.ts';
import {sector} from './sector.ts';
import type {Saved, ShapeName, ShapeType} from './shape.ts';

export type {Drag, FieldDefinition, HandleDefinition, ShapeClass, ShapeDefinition, ShapeForm, ShapeLayer, Sizes} from './define.ts';
export {textIn, TextLabel, type TextForm, type TextLabelOptions, type TextStyle} from './label.ts';
export {MultiPoint} from './multipoint.ts';
export {inRange, kindOf} from './define.ts';
export {hasValue} from './shape.ts';
export type {
	Corner, Field, FieldUnit, HandleKind, HandlePlace, Measurements, OnScreen, Saved, ShapeName, ShapeOptions, ShapeType, Step, ToolName,
	ToolOptions, Values
} from './shape.ts';

// The classes of our own shapes, for apps that make them without drawing.
export const Arc = arc.Class;
export type Arc = InstanceType<typeof Arc>;
export const Arrow = arrow.Class;
export type Arrow = InstanceType<typeof Arrow>;
export const Corridor = corridor.Class;
export type Corridor = InstanceType<typeof Corridor>;
export const Ellipse = ellipse.Class;
export type Ellipse = InstanceType<typeof Ellipse>;
export const Orbit = orbit.Class;
export type Orbit = InstanceType<typeof Orbit>;
export const Sector = sector.Class;
export type Sector = InstanceType<typeof Sector>;

/** The first one that fits is right: Leaflet's rectangles are polygons too, and its circles are circle markers. */
const types: ShapeType[] = [
	ellipse, arc, sector, arrow, corridor, orbit, line, rectangle, polygon, circle, circleMarker, multiPoint, text, marker
];

/** In the order of the toolbar. */
export const shapeNames: ShapeName[] = [
	'line', 'polygon', 'rectangle', 'circle', 'ellipse', 'arc', 'sector', 'arrow', 'corridor', 'orbit', 'marker', 'circleMarker',
	'multiPoint', 'text'
];

/**
 * Adds a new kind of shape, with a button on the toolbar. Call this before making the toolbar. It returns the class of
 * the shape, which is a Leaflet layer.
 */
export function defineShape<S extends Sizes>(definition: ShapeDefinition<S>): ShapeClass<S> {
	const shape = shapeFrom(definition);
	types.unshift(shape);
	if (!shapeNames.includes(shape.type)) { shapeNames.push(shape.type); }
	return shape.Class;
}

/** The shape type with this name. */
export function shapeNamed(name: string): ShapeType {
	const shape = types.find(s => s.type === name);
	if (!shape) { throw new Error(`Unknown shape "${name}". Known shapes: ${shapeNames.join(', ')}.`); }
	return shape;
}

/** The shape type of a layer, or nothing if it can't be edited. */
export function shapeOf(layer: Layer): ShapeType | undefined {
	return types.find(s => s.is(layer));
}

/** The outlines of shapes as lines, for highlighting them. */
export const marksOf = (layers: readonly Layer[], map: LeafletMap): XY[][] => layers.flatMap(layer => {
	const {closed = false, outline = []} = shapeOf(layer)?.onScreen(layer, map) ?? {};
	return closed ? outline.map(ring => [...ring, ...ring.slice(0, 1)]) : outline;
});

/** Whether each line or ring of a layer has the points that it needs. */
export function hasEnoughPoints(layer: Layer, shape: ShapeType): boolean {
	return partsOf(shape.getForm(layer).points).every(part => part.length >= shape.minPoints);
}

/** Makes a layer from saved data. Returns nothing if there's no shape for it. */
export function readShape(
	geometry: Geometry['type'], points: Points, saved: Partial<Saved> | undefined, map: LeafletMap,
	optionsFor: (type: ShapeName) => object | undefined
): Layer | undefined {
	for (const shape of types) {
		const form = shape.read(geometry, points, saved, map);
		if (form) { return shape.create(form, optionsFor(shape.type)); }
	}
	return undefined;
}
