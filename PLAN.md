# leaflet-drawkit: plan

leaflet-drawkit is a drawing and editing library for Leaflet 1.9 and 2.0. It does everything that leaflet-draw does, adds shapes such as arrows, corridors, orbits and sectors, and includes measuring, snapping, cutting and merging.

This plan covers what goes into the first release, how it's built, and the order of work. The measurements come from running the code in Edge on December 27, 2026.

**Contents:** [Decisions](#decisions) · [The market](#the-market) · [First release](#first-release) · [How it's built](#how-its-built) · [Speed and size targets](#speed-and-size-targets) · [Demo page](#demo-page) · [Phases](#phases) · [Tests](#tests) · [Publishing and migration](#publishing-and-migration) · [Risks](#risks)

## Decisions

Decided:

- **Leaflet versions:** 1.9 and 2.0, from one package.
- **New in the first release:** live measurements, snapping and guides, cut/split/merge, freehand, ellipse and sector. Undo/redo, keyboard and touch support are included as standard.
- **Orbit:** a line with any number of points and a width, with round ends and round bends. With two points, that's a racetrack.
- **Sector:** a slice of a ring, with an inner and an outer radius, drawn with the same three clicks as [Leaflet.draw-sector](https://github.com/jjwtay/Leaflet.draw-sector).
- **The old code is gone.** Nobody uses it, so there's nothing to import shapes saved with it either.
- **Size:** the library can get larger when a feature needs it.
- **Name:** `leaflet-drawkit`, on npm and for the GitHub repo.

Defaults in this plan, open to change:

- **Its own code, without leaflet-draw,** which crashes on load with Leaflet 2 (`L.Handler.extend is not a function`).
- **TypeScript, with types included.** `@types/leaflet` is downloaded almost as often as Leaflet itself (10.5M and 12.6M a week), so most users will expect types.
- **No other library for cut, split and merge.** `martinez-polygon-clipping` was planned for the math, but it hangs on some shapes that cross themselves, and gets the area of others wrong. The library's own math is smaller, and it was right in all of about 66,600 random cases.
- **A new, simpler API**, plus an optional import that keeps leaflet-draw's event names so existing apps can switch.
- **MIT license**, as the README already said.

## The market

| Library | Downloads a week | Leaflet 2 | Worth knowing |
|---|---|---|---|
| leaflet-draw | 470,000 | Crashes on load | Last release was in October 2018 |
| Geoman | 271,000 | [Merged into its v3 branch](https://github.com/geoman-io/leaflet-geoman/pull/1718) on November 18, not on npm yet | Measuring, snap guides, split and union are [paid](https://geoman.io/pricing), from €999 per seat a year |
| Terra Draw for Leaflet | 17,000 | Needs 1.9 | Also works with other map libraries |

Leaflet's [plugin directory](https://leafletjs.com/plugins.html) marks only two drawing tools as ready for Leaflet 2: Leaflet.Polydraw, which only does polygons, and PartiallyEditablePolyline.

So there's an opening, but it's closing. Geoman set up beta publishing for v3 on December 10, and Leaflet's 2.0 milestone has no open issues left. That's why there's a beta on npm before 1.0.

Reasons for people to pick leaflet-drawkit:

1. One package works on both Leaflet versions. Geoman needs a different major version for each, so apps must upgrade both at once.
2. Measuring, guides, split and merge are free.
3. Arrows, corridors, arcs, sectors and orbits have real sizes in meters, and stay editable after saving and loading.
4. Moving over from leaflet-draw is easy.

## First release

### Shapes

| Shape | How you draw it | Special handles | Saved as (GeoJSON) |
|---|---|---|---|
| Line | Click points | | LineString |
| Polygon | Click points | | Polygon |
| Rectangle | Drag, or click two corners | Sides, rotate | Polygon |
| Circle | Drag from the center | Radius | Point + radius |
| Ellipse | Drag from the center | Two radii, rotate | Point + radii, rotation |
| Arc | Click the center, start and end | Radii, start, end, rotate | Point + radii, angles, rotation |
| Sector | Click the center, then the inner radius and start, then the outer radius and end | Both radii, start, end, rotate | Point + radii, angles |
| Arrow | Click points, then set the width | Width | LineString + width |
| Corridor | Click points, then set the width | Width | LineString + width |
| Orbit | Click points, then set the width | Width | LineString + width |
| MultiPoint | Click points | | MultiPoint |
| Marker, circle marker | Click | | Point |
| Text | Click and type on the map | Rotate | Point + text |

- An arrow with width 0 is a plain line with an arrowhead.
- An arc is an open curved line. Its two radii can be different, and then it's part of an ellipse.
- A sector is a filled slice of a ring, or of a pie if its inner radius is 0. The slice follows the pointer around the center, so it can be wider than 180°, up to a whole ring.
- Lines and polygons can also be drawn by hand, by holding and dragging. A pencil button at the bottom switches that on. Clicks still place single points then, so both can be mixed in one shape.

### Drawing and editing

- **Click to edit.** Clicking a shape selects it and shows its handles. There's no separate edit mode with Save and Cancel, because undo covers mistakes.
- **No mouse needed.** While drawing, the arrow keys move a cross over the map, and Enter clicks there. Tab goes to the shapes, where the arrow keys choose one and Enter selects it, and then to its handles. A line in the bar says which keys to use.
- **Same keys everywhere.** Enter finishes, Esc cancels, Backspace removes the last point, Delete removes the shape, and Ctrl+Z and Ctrl+Y undo and redo. Holding Shift draws squares, keeps proportions and turns in steps of 15°. Holding Alt turns snapping off.
- **No pop-up dialogs.** Widths are set by dragging or typing, and text is typed straight onto the map.
- **Measuring.** The length of the segment, the total length, the perimeter, the area, sizes such as a width, a radius or an angle, and the position show next to the pointer, and by touch in the bar at the bottom. Units can be metric, imperial, nautical or your own.
- **Typing numbers.** Typing a number while drawing sets the exact length, direction, radius, width, angle or position. What isn't typed yet still follows the pointer. For a selected shape, the numbers in the bar at the bottom can be changed. Numbers can have another unit than the map shows, such as `750 ft`.
- **Snapping.** Points snap to corners, midpoints and edges, on drawn shapes and on any other layers you name. Guides show when a point lines up with another corner, or is parallel or square to the last segment.
- **Cut, split and merge.** Cut a hole or trim an edge, split shapes with a line, or join shapes by clicking them one after the other. A selected shape comes first. Shapes with set sizes, such as corridors, circles and sectors, become plain polygons when cut, because those sizes no longer describe them.
- **Touch.** Buttons are at least 44 px and handles have a larger touch area. Finish, Undo and Cancel buttons appear while drawing, since phones have no Esc key.
- **Toolbar.** It works with the keyboard and screen readers, has light and dark themes, and can be recolored with CSS variables. All text can be translated.

These leaflet-draw options stay: no self-crossing, point limits, repeat drawing, custom icons and styles, and number precision.

### API

```js
import {Draw, DrawToolbar} from 'leaflet-drawkit';
import 'leaflet-drawkit/style.css';

const draw = new Draw(map, {units: 'metric', snapTo: [roads]});
new DrawToolbar(draw).addTo(map);

draw.on('create', e => save(e.feature));
draw.on('update', e => save(e.feature)); // once per drag, not on every mouse move
draw.on('remove', e => forget(e.feature.id));

draw.start('corridor', {width: 500});    // start a tool from your own button
draw.undo();

const data = draw.toGeoJSON();
draw.load(data);                         // everything is editable again
```

There's also a `change` event that fires live during a drag, plus `select` and `tool` events for building your own interface.

### Saved data

```json
{
  "type": "Feature",
  "id": "k3f9",
  "geometry": {"type": "LineString", "coordinates": [[29.0, 41.0], [29.1, 41.05]]},
  "properties": {"name": "Route A", "shape": {"type": "corridor", "width": 500}}
}
```

- `geometry` is what was drawn: the points of a line, or the center of a circle or sector. Any GeoJSON tool can read it.
- `properties.shape` holds the numbers needed to edit the shape again. Your own properties are left alone.
- `draw.toGeoJSON({outline: true})` exports the filled outline instead, for tools like QGIS that don't know about widths, radii or angles.

Circles keep their radius this way. leaflet-draw loses it on export, which is one of its most upvoted open issues ([#390](https://github.com/Leaflet/Leaflet.draw/issues/390)).

## How it's built

```
src/
  geo/         math only: offsets, arcs, distances, areas, snapping, cutting, strokes
  shapes/      one file per shape
  tools/       ways of drawing: points and strokes, drag, text, merge
  edit/        selection, handles, moving, rotating
  ui/          toolbar, bar at the bottom, measurements and their input fields
  compat/      leaflet-draw's API on top of this one (separate import)
  leaflet.ts   the only file that knows about Leaflet version differences
  snap.ts      what to snap to, and showing it
  typed.ts     reads the numbers that people type
  combine.ts   cuts, splits and joins shapes
  order.ts     which shape is above which
  keys.ts      what each key asks for
  history.ts   undo and redo
  draw.ts      the Draw class
demo/          the page to try drawing on
docs/          all options and events, the guides for leaflet-draw and React
examples/      an app with React
test/
```

Six rules:

1. **A shape is one real Leaflet layer.** `Corridor` extends Leaflet's `Polygon`, stores its center line and width, and works out its outline from them. Clicks, popups, styles, canvas and deleting then work without extra code.
2. **Each shape is described in one place**, and one editor handles all of them. Apps can add their own shapes the same way:

   ```ts
   const Corridor = defineShape({
     type: 'corridor',
     minPoints: 2,
     maxPoints: Infinity,
     sizes: {width: 1000}, // in meters
     outline: ({points, width}, ground) => ..., // the corners of its polygon
     handles: [{name: 'Width', hint: 'Set the width', sets: 'width', at: ..., pull: ...}]
   });
   ```

   The class, the toolbar button, drawing, dragging, measuring, saving and loading all come from that.

3. **Handles are painted on one canvas**, not made as one page element per corner. Handles that would overlap are hidden until you zoom in. The active handle also gets a real, focusable element for the keyboard and screen readers.
4. **Input comes straight from the browser's pointer events.** That covers mouse, touch and pen, and avoids the renaming of Leaflet's mouse events between 1.9 and 2.0.
5. **Version differences stay in `leaflet.ts`.**
6. **Every change goes through one function** that records before and after. That gives undo, redo and a single `update` event per drag.

A prototype of rules 1, 3, 4 and 5 ran from the same source on Leaflet 1.9.4 and 2.0.0-beta.6. Clicks, popups, restyling, deleting, SVG, canvas, and freehand by mouse and touch all worked. Corridors were right in all 3,976 test cases, at most 1.2 m off on a 1000 m width. One set of TypeScript types also compiled in sample apps for both versions.

Sectors worked on both versions too, including slices that cross north or are wider than 180°. Large ones need extra points along their two straight sides, because a straight line on the map isn't straight on the ground. Without them, the area of a 100 km sector was up to 0.9% off. With them, it was 0.04%.

What the prototype and [Leaflet's migration guide](https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md) say `leaflet.ts` must handle:

- Use `import * as L`, and fall back for renamed classes: `L.EPSG3857 ?? L.CRS.EPSG3857`.
- Write classes with `constructor`, never `initialize`, and create objects with `new`, never with factory functions.
- Set class defaults through one helper. On 1.9, they would otherwise be written into Leaflet's own classes.
- Don't use `addInitHook`. On 1.9, it runs for every layer of the parent class.
- Set `touch-action: none` on the map while a drawing tool is active. Without it, the browser cancels touch drawing on both versions.
- Use only type names that exist in both versions.

## Speed and size targets

Measured on a polygon with 5,000 corners. leaflet-draw ran on Leaflet 1.9.4.

| | leaflet-draw | Prototype on 1.9 / 2.0 | Target |
|---|---|---|---|
| Start editing | 588 ms | 4.1 / 2.6 ms | under 16 ms |
| Zoom while editing | 113 ms | 6.6 / 4.8 ms | under 16 ms |
| One step of a drag | 2.6 ms | 1.0 / 1.0 ms | under 8 ms |
| Page elements for handles | 10,000 | 2 | under 10 |

Times cover script and layout, not painting. One frame at 60 Hz is about 16 ms. Dragging was never the slow part. Starting to edit and zooming are.

The finished code is measured in Chromium, Firefox and WebKit, on both Leaflet versions, with painting the handles and live measurements included. Each of these steps takes 2 to 8 ms, and a mouse move while drawing takes 2 to 4 ms. A corridor with 1,000 corners is just as fast. With 5,000, one step of a drag takes up to 18 ms, because the whole outline is worked out again. Orbits take longer, because each round bend has many corners: up to 15 ms with 1,000 points, and 32 ms with 5,000.

Snapping takes 0.2 ms per mouse move with 10,000 corners on the map, and 2 ms for the first move after a change, when it has to find all corners again. The target was 4 ms.

With polygons of 5,000 corners, a cut takes 0.12 s, a split 0.05 s and a merge 0.11 s. A mouse move while drawing by hand takes 0.6 ms.

Size target: under 51 kB gzipped, with the styles. It was 22 kB after phase 2, 30 kB after phase 3 with 14 tools, 40 kB after phase 4, 47 kB after phase 5, and it's 50 kB after phase 6. The import for leaflet-draw is another 7 kB, for apps that use it. leaflet-draw is 14 kB with 6 tools.

## Demo page

A full-screen map with the toolbar, opened with `npm run dev` and published on GitHub Pages. It exists from phase 1 and gains each new tool as it's built.

- **Side panel**, closed at first: the drawn shapes as live GeoJSON, with copy, download, load and clear buttons, and a list of events as they fire.
- **Switches:** Leaflet 1.9 or 2.0, SVG or canvas, units, snapping, light or dark, one shape or several, and whether edges can cross.
- **Autosave** in the browser, so a refresh doesn't lose the drawing.

It needs `npm run dev` because browsers block module scripts on pages opened by double-clicking the file.

## Phases

Each phase ends with something to try on the demo page. The first beta on npm, `1.0.0-beta.1` from December 28, 2026, has phases 1 to 5. Version 1.0.0 has all six.

### Phase 1: You can draw (done December 27, 2026)

Project setup, the demo page, `Draw`, lines, polygons and markers. Selecting, moving, reshaping, deleting, undo and redo.

**Done when** you can draw, edit and undo on the demo page with a mouse and by touch, and the tests pass on Leaflet 1.9 and 2.0.

### Phase 2: Everything leaflet-draw does (done December 27, 2026)

Rectangle with rotation, circle and circle marker, with their width, height and radius while drawing. The full toolbar, drawing rules, live measurements and units, and saving the sizes of these shapes.

**Done when** every item on a leaflet-draw feature checklist is ticked.

The checklist is complete. It's now the table in the [guide for moving over from leaflet-draw](docs/leaflet-draw.md).

### Phase 3: More shapes (done December 28, 2026)

Arc, Arrow, Corridor, Orbit, MultiPoint and Text, plus Ellipse, Sector and `defineShape` for custom shapes.

**Done when** every shape is within 0.2% of its asked size across the world test, and saving then loading gives back the same editable shape.

Sizes are in meters on the ground everywhere, so a corridor of 1000 m looks wider on the map in Oslo than in Istanbul.

### Phase 4: Precision (done December 28, 2026)

Typing exact values, snapping and guides. `draw.update()` lets apps change the size of a shape so that it can be undone.

There's no separate panel for numbers: the measurements in the bar at the bottom are the input fields. That leaves more of the map free on a phone, and there's only one place to look.

**Done when** you can draw a 500×200 m rectangle at 30° by typing the numbers, and snapping takes under 4 ms per mouse move with 10,000 corners loaded.

### Phase 5: Freehand, cut, split and merge (done December 28, 2026)

Tools for people, and `draw.cut()`, `draw.split()` and `draw.merge()` for apps. New pieces keep the look, the properties and the stacking order of the shape that they come from.

**Done when** areas add up after thousands of random operations, and undo brings back the exact originals.

### Phase 6: Version 1.0 (code done December 28, 2026)

The leaflet-draw import and migration guide, documentation and a React example. Placing points and selecting shapes with the keyboard alone, and a check with a screen reader.

**Done when** leaflet-draw's basic example runs with only its imports changed, and the library is listed in Leaflet's plugin directory.

- **leaflet-draw:** its basic example runs with only its script tags changed, and that's one of the tests. An app with `react-leaflet-draw` works too, with one line in its Vite settings.
- **React:** the example works with react-leaflet 5 on Leaflet 1.9, and with the beta of version 6 on Leaflet 2. That was tried by hand in new apps, not in the tests.
- **Screen readers:** axe-core finds no problems in the library, and the tests check what's said. Nobody has listened to a real screen reader yet.

Still to do, because it needs the owner of the repository:

1. Push the code. Until then, the links on npm to the guides don't work. The workflows in `.github/` run the tests, every night also with the newest beta of Leaflet 2. They haven't run yet.
2. Choose "GitHub Actions" as the source in the Pages settings, and add the demo's address to the README.
3. Try drawing and editing with NVDA or VoiceOver.
4. Add the library to Leaflet's plugin directory, with a pull request that adds `docs/_plugins/edit-geometries/leaflet-drawkit.md`:

   ```md
   ---
   name: leaflet-drawkit
   repo: https://github.com/prussian94/leaflet-drawkit
   author: prussian94
   author-url: https://github.com/prussian94
   demo: https://prussian94.github.io/leaflet-drawkit/
   compatible-v2: true
   ---

   Draw and edit 14 kinds of shapes, from lines and polygons to corridors, sectors and text. With live measurements, snapping, exact numbers, cut, split and merge, undo, touch and keyboard support. Works with Leaflet 1.9 and 2.0, and can take the place of Leaflet.draw by changing only the imports.
   ```

## Tests

- **Math:** run without a browser, and include a test of every shape's size at places all over the world.
- **Browser:** real mouse and touch input in Chromium, Firefox and WebKit (Safari's engine), on both Leaflet versions, with SVG and canvas.
- **Random actions:** clicks, drags, keys and undo in random order, checking that the events, the drawing and the history always agree.
- **Types:** a small app compiled against each Leaflet version.
- **Speed and size:** checked against the targets on every change, with some slack because test machines vary.
- **Moving over:** leaflet-draw's own example, and its options and events, with the finished package.
- **New Leaflet betas:** a nightly run against the latest one, on GitHub.

## Publishing and migration

- **Package:** ES module, a build for plain `<script>` pages, CSS and types. The supported range is `"leaflet": "^1.9.0 || ^2.0.0-beta.1"`, the one Leaflet recommends for plugins that support both.
- **Moving from leaflet-draw:** `leaflet-drawkit/compat` accepts the `L.Control.Draw` options and fires the old events (`draw:created`, `draw:edited`, `draw:deleted` and the rest). Apps can switch first and move to the new API later. People still click a shape to edit it, so there's no edit mode with Save and Cancel, unless an app turns one on itself with `L.EditToolbar.Edit`.
- **React:** react-leaflet 5 needs Leaflet 1.9, and its version 6 beta needs Leaflet 2. Supporting both versions covers both.
- **License:** all code is new. None of it was copied from leaflet-draw or its plugins, except for the English texts in `L.drawLocal`, which apps change by name. They're MIT-licensed too, and `compat/local.ts` says where they're from.

## Risks

- **Geoman v3 ships first.** It probably will. The early beta matters more than a complete one, and the free features and support for both Leaflet versions still set this library apart.
- **Leaflet 2 can still change.** The nightly run catches that, and fixes should stay inside `leaflet.ts`.
- **Two Leaflet versions double the testing.** Support for 1.9 can end in a later major version once few people use it.
- **Canvas handles are harder to make accessible.** That's why the active handle is a real element. It still has to be tried with a real screen reader.
