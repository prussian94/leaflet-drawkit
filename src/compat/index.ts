// The API of leaflet-draw on top of this library, for apps that use it already. Importing this adds the same things to `L`.
// That isn't possible if Leaflet is a native module, such as Leaflet 2.0, so everything has a name here too.
import * as L from 'leaflet';
import {DrawControl} from './control.ts';
import * as Draw from './draw.ts';
import * as EditToolbar from './edit.ts';
import {addEditing} from './editing.ts';
import {GeometryUtil} from './geometry.ts';
import {drawLocal} from './local.ts';

export {DrawControl, drawLocal, GeometryUtil};
export * as Draw from './draw.ts';
export * as EditToolbar from './edit.ts';
export default Draw; // some code has `import Draw from 'leaflet-draw'`, such as react-leaflet-draw
export type {DrawControlOptions, DrawToolOptions} from './control.ts';
export type {FeatureOptions} from './draw.ts';
export type {EditOptions} from './edit.ts';
export type {LayerType} from './events.ts';
export type {Precision} from './geometry.ts';

addEditing();
Object.assign(L.Control, {Draw: DrawControl});
L.Map.addInitHook(function (this: L.Map & {drawControl?: DrawControl}) {
	if ((this.options as {drawControl?: boolean}).drawControl) { this.drawControl = new DrawControl().addTo(this); }
});

const page = (globalThis as {L?: {[name: string]: unknown}}).L;
if (page?.Control === L.Control) {
	Object.assign(page, {
		Draw: {...Draw}, EditToolbar: {...EditToolbar}, drawLocal,
		GeometryUtil: Object.assign(page.GeometryUtil ?? {}, GeometryUtil) // other plugins have functions in there too
	});
}
