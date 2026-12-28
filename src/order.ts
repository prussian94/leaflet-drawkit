import * as L from 'leaflet';
import type {Layer} from 'leaflet';

/** Shapes that have the place of another one, because they were cut out of it. */
const places = new WeakMap<Layer, number>();

/** Whether there are any. Otherwise, Leaflet has all shapes in the right order. */
let isMixed = false;

/** Leaflet numbers its layers. Newer ones have larger numbers, and are above the others. */
const placeOf = (layer: Layer): number => places.get(layer) ?? L.Util.stamp(layer);

/** Puts a new shape where the one is that it was made from, so that it doesn't cover what was above that. */
export function takePlace(layer: Layer, from: Layer): void {
	places.set(layer, placeOf(from));
	isMixed = true;
}

/** Shapes from the lowest to the topmost one. */
export const inOrder = (layers: Layer[]): Layer[] =>
	isMixed ? layers.sort((a, b) => placeOf(a) - placeOf(b) || L.Util.stamp(a) - L.Util.stamp(b)) : layers;
