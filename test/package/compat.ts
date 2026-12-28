// An app that moves over from leaflet-draw. Like app.ts, it only has to compile.
import * as L from 'leaflet';
import DefaultDraw, {
	Draw, DrawControl, drawLocal, EditToolbar, GeometryUtil, type DrawControlOptions, type DrawToolOptions, type FeatureOptions,
	type LayerType, type Precision
} from 'leaflet-drawkit/compat';
import 'leaflet-drawkit/style.css';

const map = new L.Map('map', {center: [41, 29], zoom: 13}), items = new L.FeatureGroup().addTo(map);
drawLocal.draw.toolbar.buttons.polygon = 'Fläche';

const tools: DrawToolOptions = {
	polygon: {allowIntersection: false, drawError: {color: 'red'}, showArea: true, shapeOptions: {color: 'green'}}, circle: false,
	marker: {icon: new L.DivIcon({className: 'pin'}), repeatMode: true}, polyline: true
};
const options: DrawControlOptions = {
	position: 'topright', draw: tools, drawkit: {snap: false, measurements: ['area'], text: {undo: 'Zurück'}},
	edit: {featureGroup: items, remove: false, edit: {selectedPathOptions: {maintainColor: true, dashArray: '10, 10'}}, poly: {allowIntersection: false}}
};
const control = new DrawControl(options);
map.addControl(control);
control.setDrawingOptions({rectangle: {shapeOptions: {color: 'red'}}});
control.drawing.on('create', e => { document.title = `${e.feature.id}`; });
control.drawing.start('corridor');
new DrawControl({draw: false, edit: false}).addTo(map).remove();
// @ts-expect-error the shapes that people can change have to be somewhere
new DrawControl({edit: {remove: false}});
// @ts-expect-error there's no such place
new DrawControl({position: 'middle'});

const style: FeatureOptions = {shapeOptions: {color: 'red'}, maxPoints: 5, guidelineDistance: 10};
const polygon: Draw.Polygon = new Draw.Polygon(map, style);
polygon.on('disabled', e => { document.title = e.handler; });
polygon.enable().setOptions({repeatMode: true});
polygon.addVertex(new L.LatLng(41, 29));
polygon.deleteLastVertex();
polygon.completeShape();
if (polygon.enabled()) { polygon.disable(); }
const type: LayerType = polygon.type, created: string = Draw.Event.CREATED;
document.title = `${type} ${created} ${Draw.Polyline.TYPE}`;
new Draw.CircleMarker(map, {radius: 5, color: 'red'}).enable();
new DefaultDraw.Marker(map).enable();

const mode = new EditToolbar.Edit(map, {featureGroup: items});
mode.enable().save();
mode.revertLayers();
new EditToolbar.Delete(map, {featureGroup: items}).enable().removeAllLayers();

const precision: Precision = {km: 1};
document.title = GeometryUtil.readableArea(GeometryUtil.geodesicArea([new L.LatLng(41, 29)]), ['km', 'ha'], precision) +
	GeometryUtil.readableDistance(500, false, true);
