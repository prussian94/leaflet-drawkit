# API

Everything that `leaflet-drawkit` exports. The [README](../README.md) shows how the parts work together, and the types that come with the package have the same descriptions. On pages without a build step, all of this is in the global `Drawkit`.

[Draw](#draw) · [DrawToolbar](#drawtoolbar) · [Shapes](#shapes) · [Measurements and units](#measurements-and-units) · [Texts](#texts) · [Styles](#styles)

## Draw

`new Draw(map, options)` adds a drawing to a map. Use one for each map.

### Options

| Option | Default | |
|---|---|---|
| `shapeOptions` | `{}` | The options for new shapes of each type: `{polygon: {color: 'green'}}`. [Shapes](#shapes) says what each type takes. `cut` and `split` say how these tools look. |
| `selectedStyle` | none | The style of the selected shape: `{dashArray: '6 6'}` |
| `repeat` | `false` | Keeps the tool when a shape is done: `true`, or a list such as `['marker']` |
| `freehand` | `false` | People draw lines by hand. They can switch that. |
| `editable` | `true` | Whether shapes can be selected and edited |
| `historyLimit` | `100` | How many changes can be undone |
| `text` | English | Your own [texts](#texts) |
| `units` | `'metric'` | The [units](#measurements-and-units) of the measurements |
| `measurements` | `true` | Which [measurements](#measurements-and-units) show, in this order. `false` shows none. |
| `snap` | `true` | Whether points snap to shapes and guides |
| `snapTo` | `[]` | Your own layers and layer groups to snap to |

### Properties

`shapeOptions`, `selectedStyle`, `repeat`, `freehand`, `editable`, `snap`, `snapTo` and `units` can change at any time. These can only be read:

| Property | |
|---|---|
| `map` | The map |
| `shapes` | A Leaflet `FeatureGroup` with everything that's drawn. To add and remove shapes, use the methods below, so that it can be undone. |
| `selected` | The selected shapes, as a list. For now, that's one at most. |
| `tool` | The tool that's active, such as `'polygon'` or `'cut'`, or `null` |
| `canFinish` | Whether the drawing so far is a complete shape |
| `canUndo`, `canRedo` | Whether there's something to undo or redo |

### Drawing

These return the `Draw` itself, unless the table says something else. So do the methods in the next tables.

| Method | |
|---|---|
| `start(tool, options?)` | Starts a tool: a type of shape, `'cut'`, `'split'` or `'merge'`. The options are for this one shape, in addition to `shapeOptions`. |
| `addPoint(latlng)` | Places a point, as if someone clicked there |
| `finish()` | Completes the drawing. If the shape still needs a size, such as the width of a corridor, it goes on with that. |
| `stop()` | Leaves the tool. An unfinished drawing is dropped. |

### Changing shapes

| Method | |
|---|---|
| `add(shape)` | Adds a Leaflet layer or a GeoJSON feature, and returns the layer |
| `update(layer, change)` | Changes sizes, `points` or the `text` of a shape: `draw.update(layer, {width: 500})` |
| `remove(layer?)` | Removes a shape. Without one, it's the marked point of the selected shape, or else that shape. |
| `clear()` | Removes all shapes |
| `cut(area, layers?)` | Takes an area out of all shapes, or only out of these ones. Returns the shapes that this has changed or made. |
| `split(line, layers?)` | Divides all shapes that the line goes through, or only these ones. Returns the pieces. |
| `merge(layers)` | Joins areas or lines to the first one of them, and returns that |
| `select(layer)` | Selects a shape to edit it, or nothing with `null` |
| `undo()`, `redo()` | Takes back the last change, or makes it again. While drawing, that's the last point. |
| `destroy()` | Takes the drawing and its toolbar off the map |

### Saving and measuring

| Method | |
|---|---|
| `toGeoJSON(options?)` | All shapes as a GeoJSON `FeatureCollection`. With `{outline: true}`, shapes with sizes are polygons and lines, for other programs. |
| `load(data)` | Replaces the drawing with GeoJSON. This can't be undone, and fires no events. |
| `get(id)` | The layer of the shape with this `id` |
| `measure(layer)` | The [measurements](#measurements-and-units) of a shape |

### Events

`draw.on(name, listener)`, `once` and `off` work like those of Leaflet.

| Event | What it has | When |
|---|---|---|
| `create`, `update`, `remove` | `layer`, `shape`, `feature` | A shape was added, changed or removed, also by undo and redo. An update fires once per change, at the end of a drag for example. |
| `change` | `layer`, `shape`, `feature` | A shape is being changed. It fires many times during a drag. |
| `select` | `layers` | Another shape was selected, or none |
| `tool` | `tool` | A tool was started, or stopped (`null`) |
| `point` | `shape`, `points` | A point was placed while drawing, or taken back. These are the points so far. |
| `state` | | Something that a toolbar shows may have changed, such as `canUndo` |

`shape` is the type, such as `'polygon'`, and `feature` is the shape as GeoJSON.

## DrawToolbar

`new DrawToolbar(draw, options).addTo(map)` adds the buttons. It's a normal Leaflet control. A drawing can have several toolbars, for example with the tools on one side of the map and the actions on the other.

| Option | Default | |
|---|---|---|
| `position` | `'topleft'` | The corner of the map |
| `tools` | all shapes | The shapes to offer, in this order |
| `actions` | `['undo', 'redo', 'cut', 'split', 'merge', 'remove']` | The buttons below them. There's also `'clear'`, which deletes everything, and `'snap'`, which turns snapping on and off. |

## Shapes

Each type of shape takes Leaflet's options for its class, and these. Sizes that are given here aren't asked for while drawing. Lengths are in meters, and angles are in degrees clockwise. `start` and `end` count from north.

| Type | Class | Sizes | Rules |
|---|---|---|---|
| `line` | Leaflet's `Polyline` | | `maxPoints`, `allowSelfIntersection` |
| `polygon` | Leaflet's `Polygon` | | `maxPoints`, `allowSelfIntersection` |
| `rectangle` | Leaflet's `Polygon` or `Rectangle` | `width`, `height`, `rotation` | |
| `circle` | Leaflet's `Circle` | `radius` | |
| `ellipse` | `Ellipse` | `radiusX`, `radiusY`, `rotation` | |
| `arc` | `Arc` | `radiusX`, `radiusY`, `rotation`, `start`, `end` | |
| `sector` | `Sector` | `innerRadius`, `outerRadius`, `start`, `end` | |
| `arrow` | `Arrow` | `width` | `maxPoints`, `allowSelfIntersection` |
| `corridor` | `Corridor` | `width` | `maxPoints`, `allowSelfIntersection` |
| `orbit` | `Orbit` | `width` | `maxPoints`, `allowSelfIntersection` |
| `marker` | Leaflet's `Marker` | | |
| `circleMarker` | Leaflet's `CircleMarker` | `radius`, in pixels | |
| `multiPoint` | `MultiPoint` | | `maxPoints` |
| `text` | `TextLabel` | `text`, `rotation`, and the CSS styles `color`, `backgroundColor`, `fontSize` and `fontFamily` | |

With `allowSelfIntersection: false`, edges can't cross. `maxPoints` is the most points that a shape can have.

`new Corridor(points, options)` and the other classes make layers without anyone drawing. Their points and sizes are in `layer.form`, and `layer.setForm({width: 500})` changes them. For shapes in a drawing, use `draw.update` instead, so that it can be undone.

`defineShape(definition)` adds your own type of shape and returns its class. The [README](../README.md#your-own-kinds-of-shapes) has an example, and [define.ts](../src/shapes/define.ts) describes every part of a definition.

## Measurements and units

`draw.measure(layer)` returns what's known about a shape, in meters, square meters and degrees. The option `measurements` takes these names:

| Name | What it is |
|---|---|
| `segment` | The lengths of the edges next to the point that's being placed or moved |
| `length` | The length of a line |
| `width`, `height` | The size of a rectangle, or the width of a corridor, an orbit or an arrow |
| `radius` | One radius, or both. `draw.measure` has `radius`, `radiusX` and `radiusY`, or `innerRadius` and `outerRadius`. |
| `rotation` | How far a shape is turned |
| `angle` | The angle of an arc or a sector |
| `direction` | The direction of the edge that's being drawn, or where an arc or a sector starts and ends |
| `perimeter`, `area` | The size of an area |
| `position` | Where a point is |

`units` is `'metric'`, `'imperial'` or `'nautical'`, or your own functions. Those that you leave out stay metric:

```js
draw.units = {
	length: meters => `${meters.toFixed()} m`,
	area: squareMeters => `${squareMeters.toFixed()} m²`,
	angle: degrees => `${degrees.toFixed()}°`,
	position: ({lat, lng}) => `${lat.toFixed(4)}, ${lng.toFixed(4)}`
};
```

## Texts

`text` replaces any of the texts, for example to translate them: `new Draw(map, {text: {polygon: 'Fläche', undo: 'Zurück'}})`. [text.ts](../src/text.ts) has all names with the English texts. Some have places for numbers, such as `'Point {number} of {total}'`.

## Styles

Set these CSS variables on the page or on the map to change the look:

| Variable | |
|---|---|
| `--ldk-accent`, `--ldk-on-accent` | The color of handles and active buttons, and of the icons and texts on it |
| `--ldk-surface`, `--ldk-text`, `--ldk-hover`, `--ldk-border` | The colors of the toolbar, the bar and the labels |
| `--ldk-handle` | The inside of handles |
| `--ldk-guide` | The guides for snapping |
| `--ldk-error` | Messages about why something isn't possible |
| `--ldk-size` | The size of a button. It's `36px`, and `44px` on touch screens. |
| `--ldk-radius` | How round the corners are |
