# Moving over from leaflet-draw

leaflet-draw doesn't work with Leaflet 2.0, and its last release was in 2018. leaflet-drawkit can take its place in two steps:

1. **Change the imports.** Your code stays as it is, with `L.Control.Draw`, its options and the `draw:…` events. That also gives your app undo, snapping, touch support and measurements.
2. **Switch to the new API** when you want more, such as other shapes or typed-in sizes. You can do that later, and bit by bit.

## Step 1: change the imports

```sh
npm uninstall leaflet-draw
npm install leaflet-drawkit
```

```diff
-import 'leaflet-draw';
-import 'leaflet-draw/dist/leaflet.draw.css';
+import 'leaflet-drawkit/compat';
+import 'leaflet-drawkit/style.css';
```

With script tags, replace leaflet-draw's two files with these three:

```html
<link rel="stylesheet" href="https://unpkg.com/leaflet-drawkit/dist/style.css">
<script src="https://unpkg.com/leaflet-drawkit/dist/leaflet-drawkit.global.js"></script>
<script src="https://unpkg.com/leaflet-drawkit/dist/compat.global.js"></script>
```

If you use TypeScript, you can keep `@types/leaflet-draw`.

### With Leaflet 2.0

As a module, Leaflet 2.0 has no `L` that plugins can add things to. So import them by name:

```js
import {DrawControl, Draw, drawLocal} from 'leaflet-drawkit/compat';

map.addControl(new DrawControl({edit: {featureGroup: items}})); // L.Control.Draw
map.on(Draw.Event.CREATED, e => items.addLayer(e.layer)); // L.Draw.Event.CREATED
new Draw.Polygon(map).enable(); // new L.Draw.Polygon(map).enable()
drawLocal.draw.toolbar.buttons.polygon = 'Fläche'; // L.drawLocal
```

`EditToolbar` and `GeometryUtil` have names there too. This also works with Leaflet 1.9.

### With react-leaflet-draw

react-leaflet-draw imports leaflet-draw itself. Tell your bundler to use this package instead, for example in `vite.config.js`:

```js
export default defineConfig({
	resolve: {alias: {'leaflet-draw': 'leaflet-drawkit/compat'}}
});
```

Then remove the import of `leaflet.draw.css`, and add `import 'leaflet-drawkit/style.css'`. `EditControl` and its props stay as they are.

### What people notice

- They click a shape to edit it. There's no edit mode with Save and Cancel, because they can undo everything.
- A new shape is selected right away.
- Measurements show for every shape, and points snap to other shapes. To turn that off, add `drawkit: {measurements: false, snap: false}` to the options of the control. It takes all [options of `Draw`](api.md#options).
- If a tool is started while a shape is almost done, that shape is finished and not dropped.

### What your code notices

- `draw:edited` and `draw:deleted` fire after each change, and not once for all changes when people press Save.
- `draw:created` also fires when someone undoes a deletion, and `draw:deleted` when they undo a new shape. An app that saves on these events stays right.
- `draw:editstart` fires when someone starts to change a shape, and `draw:editstop` when they leave it.
- `draw:deletestart` and `draw:deletestop` only fire if your code uses `L.EditToolbar.Delete`, or if shapes can be deleted but not edited.
- `draw:toolbaropened`, `draw:toolbarclosed` and `draw:markercontext` never fire.
- Shapes keep to `allowIntersection: false` and `maxPoints` when people edit them later, too.
- `L.drawLocal` texts show if you change them. The others are new, because there's more to say. `drawkit: {text: {…}}` has [all of them](api.md#texts).

### What isn't there

- Extending the classes with `L.Draw.Polygon.extend({…})`, and private methods such as `_onMouseMove`. `control._toolbars.draw._modes.polygon.handler` works, because many apps use it.
- The options `drawError`, `guidelineDistance`, `showArea`, `showLength`, `showRadius`, `precision`, `factor`, `touchIcon` and `zIndexOffset`, and an `icon` for the points of a line. They can stay in your code, and do nothing.
- `L.Edit`, `L.Toolbar`, `L.Draw.Tooltip`, `L.LatLngUtil` and `polygon.intersects()`. `layer.editing.enable()` works.
- Controls for two different feature groups on one map at the same time.

## Step 2: switch to the new API

`control.drawing` is the new [`Draw`](api.md#draw) behind the control. So you can already use everything it has, such as `control.drawing.undo()` or `control.drawing.start('ellipse')`.

Without the control, an app looks like this:

```diff
-const items = new L.FeatureGroup().addTo(map);
-map.addControl(new L.Control.Draw({
-	draw: {circle: false, polygon: {allowIntersection: false}},
-	edit: {featureGroup: items}
-}));
-map.on('draw:created', e => {
-	items.addLayer(e.layer);
-	save(e.layer.toGeoJSON());
-});
+const draw = new Draw(map, {shapeOptions: {polygon: {allowSelfIntersection: false}}});
+new DrawToolbar(draw, {tools: ['line', 'polygon', 'rectangle', 'marker', 'circleMarker']}).addTo(map);
+draw.on('create', e => save(e.feature));
```

| leaflet-draw | leaflet-drawkit |
|---|---|
| `polyline`, `circlemarker` | `line`, `circleMarker`. The other types have the same name. |
| `shapeOptions`, `icon`, `setDrawingOptions()` | `draw.shapeOptions`, which can change at any time |
| `allowIntersection: false` | `allowSelfIntersection: false` in the `shapeOptions` |
| `maxPoints` | `maxPoints` in the `shapeOptions` |
| `repeatMode` | `repeat`, for all shapes or only for some |
| `showLength`, `showArea`, `showRadius` | `measurements` |
| `metric`, `feet`, `nautic`, `precision` | `units`: a system, or your own functions |
| Tools that are `false`, `remove: false` | `tools` and `actions` of `DrawToolbar` |
| `edit: false` | `editable: false` |
| `selectedPathOptions` | `selectedStyle` |
| `edit.featureGroup` | `draw.shapes`, which new shapes go into by themselves. `draw.add()` takes the layers you already have. |
| `layer.editing.enable()` | `draw.select(layer)` |
| Clear All | The action `'clear'`, and `draw.clear()` |
| `L.drawLocal` | `text` |
| `draw:created`, `draw:edited`, `draw:deleted` | `create`, `update` and `remove`, for one shape each |
| `draw:drawstart`, `draw:drawstop`, `draw:canceled` | `tool` |
| `draw:drawvertex` | `point` |
| `draw:editmove`, `draw:editresize`, `draw:editvertex` | `change` |
| `draw:editstart`, `draw:editstop` | `select` |
| `enable()`, `disable()` | `draw.start('polygon')`, `draw.stop()` |
| `addVertex()`, `deleteLastVertex()`, `completeShape()` | `draw.addPoint()`, `draw.undo()`, `draw.finish()` |
| `L.GeometryUtil` | `draw.measure(layer)` |

Circles keep their radius when they're saved and loaded with `draw.toGeoJSON()` and `draw.load()`. For circles that you saved with leaflet-draw, make the layer yourself and add it: `draw.add(new L.Circle(center, {radius}))`.
