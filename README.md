# leaflet-drawkit

Draw and edit shapes on [Leaflet](https://leafletjs.com/) maps with a mouse, by touch or with only the keyboard. It works with Leaflet 1.9 and 2.0.

**[Try the demo](https://prussian94.github.io/leaflet-drawkit/)**

It draws lines, polygons, rectangles, circles, ellipses, arcs, sectors, arrows, corridors, orbits, markers and text. Shapes can be cut, split and merged. You see the measurements while you draw, and you can type exact numbers instead. Points snap to other shapes, sizes are right in meters everywhere on the map, and everything can still be edited after saving and loading.

```sh
npm install leaflet leaflet-drawkit
```

[All options, methods and events](docs/api.md) · [Use it with React](docs/react.md) · [Move over from leaflet-draw](docs/leaflet-draw.md)

## Try it

The [demo](https://prussian94.github.io/leaflet-drawkit/) is a map to draw on. Its Data button opens a panel with the drawing as GeoJSON, and switches for the units, the Leaflet version and more.

To run it on your own computer, you need a copy of this repository and [Node.js](https://nodejs.org/) 22.12 or later:

```sh
npm install
npm run dev
```

| To do this | Mouse or touch | Keys |
|---|---|---|
| Place a point | Click | The arrow keys move a cross over the map, with Shift in larger steps. Enter clicks there. |
| Draw a line, a polygon or a group of markers | Click its points. Then click the last one again, or Finish. With Shift, edges go in steps of 15°. | Enter finishes it. With the cross, press it twice at the same place. |
| Draw a line or a polygon by hand | Switch on the pencil at the bottom. Then hold down and draw. Clicks still place single points. | |
| Draw a rectangle, a circle or an ellipse | Drag, or click twice. With Shift, it's a square or a circle. | |
| Draw an arrow, a corridor or an orbit | Click its points and finish, like a line. Then move away from the line and click, to set the width. | Enter keeps the width as it is |
| Draw an arc | Click its center, its start and its end | |
| Draw a sector | Click its center, then where the inner edge starts, and then where the outer edge ends. For a slice of a pie, make the second click right next to the center. | |
| Write a text | Click where it goes, type, and click somewhere else | Enter finishes it, Shift+Enter starts a new line |
| Stop drawing | The ✕ button | Esc |
| Select a shape | Click it | Tab to the shapes, then the arrow keys and Enter |
| Change a selected text | Click it | Tab to it, then Enter |
| Move a shape or a point | Drag it | Tab to a point or to the whole shape, then the arrow keys |
| Add a point | Drag the small circle on an edge | |
| Change a width, a radius or an angle | Drag its handle | Tab to the handle, then the arrow keys |
| Turn a shape | Drag the handle above it. With Shift, it turns in steps of 15°. | Tab to the handle, then the arrow keys |
| Draw with exact numbers | The ruler button at the bottom | Type the number. Tab goes to the next one, and Enter uses them. |
| Change the numbers of a selected shape | Click a number at the bottom | Type the number, then Enter |
| Cut a piece or a hole out of shapes | The scissors button. Then draw around what to cut out, like a polygon. | Enter cuts |
| Split shapes | The Split button. Then draw a line all the way through them. | Enter splits |
| Merge shapes | The Merge button. Then click the first shape, and the ones to add to it. | Enter finishes it |
| Place a point without snapping | Hold Alt. By touch, switch snapping off in the Data panel. | |
| Delete a shape or a point | Click it, then the bin | Delete |
| Undo and redo | The arrow buttons | Ctrl+Z, Ctrl+Y |

## Use it

```js
import * as L from 'leaflet';
import {Draw, DrawToolbar} from 'leaflet-drawkit';
import 'leaflet-drawkit/style.css';

const map = new L.Map('map', {center: [41, 29], zoom: 13});
const draw = new Draw(map);
new DrawToolbar(draw).addTo(map);

draw.on('create', e => console.log('new', e.feature));
const data = draw.toGeoJSON(); // everything that's drawn
draw.load(data); // replaces the drawing
draw.start('polygon'); // for your own buttons
```

On a page without a build step, add `dist/leaflet-drawkit.global.js` and `dist/style.css` after Leaflet's own files. The classes are `Drawkit.Draw` and `Drawkit.DrawToolbar` there.

The shapes are called `line`, `polygon`, `rectangle`, `circle`, `ellipse`, `arc`, `sector`, `arrow`, `corridor`, `orbit`, `marker`, `circleMarker` (a dot), `multiPoint` (a group of markers) and `text`. Each one is a normal Leaflet layer in `draw.shapes`, so popups and styles work as usual.

`draw.destroy()` takes the drawing and its toolbar off the map again, for example when a component of your app goes away.

**With React,** all of this goes into a small component. [examples/react](examples/react) is a complete app.

**If your app uses leaflet-draw,** you only have to change its imports. `leaflet-drawkit/compat` has the same `L.Control.Draw`, options and events. The [guide](docs/leaflet-draw.md) says what's different.

### Options

```js
const draw = new Draw(map, {
	shapeOptions: { // for new shapes: Leaflet's options, sizes, and rules
		polygon: {color: 'green', allowSelfIntersection: false}, // its edges can't cross
		line: {maxPoints: 10},
		corridor: {width: 500}, // in meters; people only draw its points then
		marker: {icon: myIcon}
	},
	selectedStyle: {dashArray: '6 6'}, // how the selected shape looks
	repeat: true, // keeps the tool for the next shape; ['marker'] does that for markers only
	freehand: true, // people draw lines and polygons by hand; they can switch that
	editable: false, // shapes can be drawn, but not selected or changed
	snapTo: [roads] // your own layers that points snap to, besides the drawn shapes
});

new DrawToolbar(draw, {
	position: 'topright',
	tools: ['rectangle', 'circle'],
	actions: ['undo', 'redo', 'cut', 'split', 'merge', 'remove', 'clear', 'snap'] // all but the last two are there by default
}).addTo(map);
```

You can also change `draw.shapeOptions`, `draw.selectedStyle`, `draw.repeat`, `draw.freehand`, `draw.editable`, `draw.snap` and `draw.snapTo` later. To translate the buttons and messages, pass your own `text`. The names are in [text.ts](src/text.ts).

Colors and sizes are CSS variables, such as `--ldk-accent`. They're at the top of [style.css](src/style.css). The toolbar is dark on pages with the CSS `color-scheme: dark`.

### Events

| Event | When |
|---|---|
| `create`, `update`, `remove` | A shape was added, changed or removed, also by undo and redo. `e.feature` is the shape as GeoJSON, and `e.layer` is its Leaflet layer. |
| `change` | The same, but many times while a shape is dragged |
| `select` | Another shape was selected, or none: `e.layers` |
| `tool` | A tool was started or stopped: `e.tool` is its name, such as `'polygon'` or `'cut'`, or `null` |
| `point` | A point was placed while drawing, or taken back: `e.points` are the points so far |
| `state` | For your own buttons: something like `draw.canUndo` or `draw.canFinish` may have changed |

### Shapes from your app

Your app can also make shapes itself. Lengths are in meters, and directions in degrees clockwise from north:

```js
import {Corridor, Sector, TextLabel} from 'leaflet-drawkit';

const corridor = new Corridor([[41, 29], [41.02, 29.05]], {width: 500, color: 'green'});
draw.add(corridor);
draw.add(new Sector([41, 29], {innerRadius: 1000, outerRadius: 2000, start: 30, end: 90}));
draw.add(new TextLabel([41, 29], {text: 'Gate 5', fontSize: '20px'}));

draw.update(corridor, {width: 800}); // fires `update`, and can be undone
console.log(corridor.form); // its points and its width
```

`draw.update` changes any shape in the drawing: its sizes, its `points` or its `text`. It throws an error if the shape doesn't have that size, or can't have that number. A rectangle takes `width`, `height` and `rotation`, and a circle takes `radius`.

| Class | Sizes |
|---|---|
| `Arrow`, `Corridor`, `Orbit` | `width`. An arrow with the width 0 is a thin line. An orbit is a corridor with round ends and bends. |
| `Ellipse` | `radiusX`, `radiusY`, `rotation` |
| `Arc` | The same, and `start` and `end` |
| `Sector` | `innerRadius`, `outerRadius`, `start`, `end`. The inner radius is 0 by default, and that's a slice of a pie. |
| `TextLabel` | `text`, `rotation` |
| `MultiPoint` | None, only a list of points |

For the other shapes, `draw.add` takes Leaflet's own layers, such as `new L.Circle([41, 29], {radius: 500})`. It also takes GeoJSON features.

### Cut, split and merge

`draw.start('cut')`, `draw.start('split')` and `draw.start('merge')` start these tools. If a shape is selected, it comes first: a cut that hits it leaves the others alone, and merging adds others to it. Without one, a cut or a split changes everything that it goes through.

Your app can also do it without anyone drawing:

```js
const area = new L.Circle([41, 29], {radius: 500}); // or a GeoJSON feature
const changed = draw.cut(area); // takes the area out of all shapes that it touches
const pieces = draw.split(new L.Polyline([[41.01, 28.9], [41.01, 29.1]]), changed); // splits only these shapes
if (pieces.length > 1) { draw.merge(pieces); } // returns the merged shape
```

- Areas can be merged with areas, and lines with lines. Lines are connected at the ends that are closest to each other. The merged shape looks like the first one and has its properties.
- If a cut or a split leaves several pieces, the largest one is still the shape, and the others are new shapes with the same look and properties.
- Polygons and lines stay the same layer, with an `update` event. A corridor, a circle or a rectangle becomes a polygon, because its sizes don't describe it any more. That's a new layer with another `id`, so there's a `remove` event and a `create` event.
- One undo brings back everything that was there before.
- Markers, dots and texts can't be cut or merged.

### Your own kinds of shapes

`defineShape` adds a new kind of shape. It gets a button on the toolbar and works like the others: with handles, measurements, undo, saving and loading. This is all that a star needs:

```js
import {defineShape} from 'leaflet-drawkit';

const Star = defineShape({
	type: 'star', // its name for `draw.start` and in saved data
	label: 'Star', // on its button
	icon: '<path d="m12 3 3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z"/>', // the inside of an SVG that's 24 by 24 large
	sizes: {radius: 1000, tips: 5, rotation: 0}, // and their defaults
	outline: ({points: [center], radius, rotation, tips}, ground) => Array.from({length: 2 * tips}, (_, i) =>
		ground.destination(center, i % 2 ? radius / 2 : radius, rotation + i * 180 / tips)),
	handles: [{
		name: 'Tip', // for screen readers
		hint: 'Drag the tip outward', // while drawing
		sets: ['radius', 'rotation'],
		at: ({points: [center], radius, rotation}, ground) => ground.destination(center, radius, rotation),
		pull: ({points: [center]}, to, ground) =>
			({radius: ground.distance(center, to), rotation: ground.bearing(center, to)})
	}]
});

const draw = new Draw(map); // make the drawing and its toolbar after that
draw.add(new Star([41, 29], {radius: 500}));
```

- `outline` turns the points and sizes into the corners of the shape.
- A shape has one point, its center. For one that's drawn like a line, set `minPoints` and `maxPoints`.
- `closed: false` makes a line instead of an area.
- `ground` has `distance`, `bearing` and `destination`, in meters and degrees, and `pixel`, which is the length of a pixel at a place.
- Sizes can have any names except `points` and `type`.
- People can type all sizes of a selected shape, such as the `tips` of a star. While drawing, they can type those that the handle sets. `fields` changes which numbers they can type.

[define.ts](src/shapes/define.ts) describes the rest. In TypeScript, this makes `draw.start('star')` and the options of the shape known:

```ts
declare module 'leaflet-drawkit' {
	interface ShapeOptions {
		star?: L.PolylineOptions & {radius?: number; tips?: number; rotation?: number};
	}
}
```

### Saved shapes

GeoJSON has no circles or corridors. They're saved as what they're made from, such as a point or a line, and `properties.shape` has the rest:

```json
{
	"type": "Feature",
	"id": "k3f9x0q2ab",
	"geometry": {"type": "LineString", "coordinates": [[29, 41], [29.05, 41.02]]},
	"properties": {"shape": {"type": "corridor", "width": 500}}
}
```

`draw.load` makes the same shapes of that again. Your own properties stay as they are.

Other programs only show the point or the line. For those, `draw.toGeoJSON({outline: true})` has the shapes as they look on the map: a corridor or a circle is a polygon then, and can't be edited as a corridor or a circle any more.

### Exact numbers

People can type the length and direction of the next edge, the position of a point, and the sizes of a shape. For a rectangle of 500 by 200 m that's turned by 30°, they click its first corner and type `500`, Tab, `200`, Tab, `30`, Enter.

What they haven't typed yet still follows the pointer. A number can have another unit than the map shows, such as `2 km`, `750 ft` or `1.5 NM`. Without one, it's in meters, in feet or in nautical miles, depending on `units`. Positions can be decimal degrees such as `41.01, 28.97`, or degrees, minutes and seconds.

For shapes of a fixed size, set the size in your code: `draw.start('rectangle', {width: 500, height: 200})`. One click places the rectangle then, with its center there.

### Snapping

A point that comes within 10 pixels of a corner, the middle of an edge or an edge snaps to it. By touch, it's 20 pixels. Guides show when a point lines up with another corner, or when an edge is parallel or square to the one before it.

Points snap to all drawn shapes, and to the layers and layer groups in `snapTo` that are on the map. `snap: false` turns it off, and the toolbar action `'snap'` is a button for that. With 10,000 corners on the map, snapping takes less than a millisecond per mouse move.

### Keyboard and screen readers

Everything works without a mouse. When a tool is started with the keyboard, a cross shows on the map, and a line at the bottom says which keys to use. The toolbar is one stop for Tab, and the arrow keys go through its buttons.

Screen readers hear what to do next, where the cross is, how large the shape is and which point is selected. While people draw, the map has the role `application`, so that the arrow keys get to it. If your map has a name of its own (`aria-label`), it stays.

### Measurements

Lengths, areas and positions show next to the pointer while you draw or drag. On a touch screen, and for the selected shape, they're at the bottom of the map. These options change what shows:

```js
const draw = new Draw(map, {
	units: 'imperial', // or 'metric' (the default) or 'nautical'
	measurements: ['length', 'area'] // only these; false shows none
});

draw.units = 'metric'; // at any time
draw.units = {area: m2 => `${Math.round(m2)} sq m`}; // your own text for `length`, `area`, `angle` or `position`
draw.measure(layer); // {perimeter: 11524.1, area: 8300915.6}, in meters and square meters
```

The other measurements are `segment`, `width`, `height`, `radius`, `rotation`, `angle`, `direction`, `perimeter` and `position`. Numbers are written the way the page's language does it. On a flat map with `CRS.Simple`, such as a floor plan, they're in the map's own units.

## Work on it

| Command | What it does |
|---|---|
| `npm run dev` | Opens the demo and updates it as you edit |
| `npm test` | Runs all checks. The first time, get the browsers with `npx playwright install`. |
| `npm run build` | Builds the package into `dist/` |

[PLAN.md](PLAN.md) explains how it's built, and why.

## Contributing

Contributions, issues, and feature requests are welcome! Here’s how you can contribute:

1. Fork the repository.
2. Create a new branch for your feature (`git checkout -b feature-name`).
3. Commit your changes (`git commit -m 'Add a new feature'`).
4. Push to the branch (`git push origin feature-name`).
5. Open a pull request.

For major changes, please open an issue first to discuss what you would like to change.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for more details.
