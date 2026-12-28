import * as L from 'leaflet';
import type {FeatureGroup, LatLng, LatLngExpression, Layer, Map as LeafletMap, Path, PathOptions, Point} from 'leaflet';
import type {Feature} from 'geojson';
import {Combiner} from './combine.ts';
import {Editor} from './edit/editor.ts';
import {Handles, PANE} from './edit/handles.ts';
import {
	featureOf, featuresOf, identify, idOf, layerFrom, outlineOf, type ShapeCollection, type ShapeData, type ShapeFeature
} from './geojson.ts';
import {copyForm, partsOf, sameForm, type Form, type Points} from './geo/points.ts';
import {History, type Change} from './history.ts';
import {Input} from './input.ts';
import {ARROWS, Keys, type Command} from './keys.ts';
import {Emitter, onScreenCopy} from './leaflet.ts';
import {inOrder} from './order.ts';
import {
	hasEnoughPoints, inRange, kindOf, shapeNamed, shapeNames, shapeOf, type Measurements, type ShapeName, type ShapeType, type ToolName,
	type ToolOptions
} from './shapes/index.ts';
import {Snapper} from './snap.ts';
import {defaultText, type Text} from './text.ts';
import {DragTool} from './tools/drag.ts';
import {MergeTool} from './tools/merge.ts';
import {PathTool, type Placed} from './tools/path.ts';
import {PointTool} from './tools/point.ts';
import {TextTool} from './tools/text.ts';
import type {Entry, Plan, Tool} from './tools/tool.ts';
import type {Place} from './typed.ts';
import {Label} from './ui/label.ts';
import {Readout, type MeasurementName, type Reading} from './ui/readout.ts';
import type {Units, UnitSystem} from './units.ts';

/** How the area or the line for cutting and splitting looks while it's drawn. */
const TOOL_STYLE = {color: '#d92d20', weight: 2, dashArray: '6 5', fillOpacity: 0.1};
/** How far an arrow key moves the cross while drawing, in pixels. With Shift, it's the larger number. */
const STEPS = [10, 50];
/** Screen readers hear where the cross is when it has been there for so many milliseconds. */
const PAUSE = 500;

export interface DrawOptions {
	/** The options for new shapes of each type. `cut` and `split` say how these tools look. */
	shapeOptions?: ToolOptions;
	/** A style for the selected shape, such as `{dashArray: '6 6'}`. It gets its own one back afterwards. */
	selectedStyle?: PathOptions;
	/** Keeps the tool when a shape is done, to draw another one: always, or only for some shapes. */
	repeat?: boolean | readonly ToolName[];
	/** Whether people draw lines by hand, by holding the button down or with a finger. They can switch that. */
	freehand?: boolean;
	/** Whether shapes can be selected and edited. The default is `true`. */
	editable?: boolean;
	/** How many changes can be undone. The default is 100. */
	historyLimit?: number;
	/** Texts to show instead of the English ones. */
	text?: Partial<Text>;
	/** The units of the measurements. The default is `'metric'`. */
	units?: UnitSystem | Partial<Units>;
	/**
	 * Which measurements to show while drawing and editing, in this order: `'segment'`, `'length'`, `'width'`, `'height'`,
	 * `'radius'`, `'rotation'`, `'angle'`, `'direction'`, `'perimeter'`, `'area'` and `'position'`. The default is all of
	 * them, and `false` shows none.
	 */
	measurements?: boolean | readonly MeasurementName[];
	/** Whether points snap to corners and edges that are close, and to where they line up. The default is `true`. */
	snap?: boolean;
	/** Other layers to snap to, besides the drawn shapes: roads, for example. */
	snapTo?: readonly Layer[];
	/** A group of the app that the shapes are in. The app adds it to the map. @internal */
	shapes?: FeatureGroup;
}

/** What to change about a shape: its sizes by name, its points, or the words of a text. */
export interface ShapeChange {
	/** In the same structure as the shape has them. For a circle, it's the center. */
	points?: LatLngExpression | readonly LatLngExpression[] | readonly LatLngExpression[][] | readonly LatLngExpression[][][];
	text?: string;
	[size: string]: unknown;
}

export interface ShapeEvent {
	layer: Layer;
	/** The type of shape, such as `'polygon'`. */
	shape: ShapeName;
	/** The shape as GeoJSON. For `remove`, as it was before. */
	feature: ShapeFeature;
}

/**
 * Undoing and redoing fire `create`, `update` and `remove` too, so an app that saves on these events stays up to date.
 * Loading fires nothing.
 */
export interface DrawEvents {
	/** A shape was added. */
	create: ShapeEvent;
	/** A shape was changed. It fires once per change, at the end of a drag for example. */
	update: ShapeEvent;
	/** A shape was removed. */
	remove: ShapeEvent;
	/** A shape is being changed. It fires many times during a drag. */
	change: ShapeEvent;
	/** Other shapes were selected, or none. */
	select: {layers: readonly Layer[]};
	/** Another tool was started, or none is active any more. */
	tool: {tool: ToolName | null};
	/** Points were placed while drawing, or taken back. These are the points so far. `shape` is the name of the tool. */
	point: {shape: ToolName; points: LatLng[]};
	/** Something that a toolbar shows may have changed, such as `canUndo`. */
	state: object;
	/**
	 * The shape that's being drawn or edited is changing, and this is its size now. While drawing with a mouse, it's `null`,
	 * because the label next to it has the numbers. @internal
	 */
	measure: {measurements: Reading | null};
	/** Someone typed a number on the map, and this is its first digit. @internal */
	digit: {digit: string};
	/** Something that people see, for those who hear it. @internal */
	tell: {words: string};
	/** The drawing was removed from the map. @internal */
	destroy: object;
}

/** Draws and edits shapes on a map. */
export class Draw extends Emitter<DrawEvents> {
	/** Everything that's drawn. */
	readonly shapes: FeatureGroup;
	/** The map this draws on. */
	readonly map: LeafletMap;
	/** The options for new shapes of each type. The next shape has what's in here when it's started. */
	shapeOptions: ToolOptions;
	/** The style of the selected shape. It counts from the next selection on. */
	selectedStyle: PathOptions | null;
	/** Whether the tool stays when a shape is done, for all shapes or only for some. */
	repeat: boolean | readonly ToolName[];
	/** @internal */
	readonly text: Text;
	/** @internal */
	readonly readout: Readout;
	/** @internal */
	readonly label: Label;
	/** @internal */
	readonly snapper: Snapper;

	/** @internal */
	protected readonly history: History;
	private readonly handles: Handles;
	private readonly editor: Editor;
	private readonly input: Input;
	private readonly keys: Keys;
	private readonly touchAction: string;
	/** What the map says about itself to screen readers while people draw. */
	private readonly attributes: {[name: string]: string};
	/** What it said before that. */
	private replaced: [name: string, value: string | null][] = [];
	private readonly ownsShapes: boolean;
	private active: Active | null = null;
	private isEditable: boolean;
	private isFreehand: boolean;
	/** The sizes that people gave the last shape of each type, and the zoom they did that at. */
	private readonly sizes: {[type: string]: {sizes: object; zoom: number} | undefined} = {};
	/** Hides the last message. */
	private timer: ReturnType<typeof setTimeout> | undefined;
	/** Tells screen readers where the cross is. */
	private pause: ReturnType<typeof setTimeout> | undefined;

	constructor(map: LeafletMap, options: DrawOptions = {}) {
		super();
		const {historyLimit = 100, text, units = 'metric', measurements = true} = options;
		this.map = map;
		this.shapeOptions = options.shapeOptions ?? {};
		this.selectedStyle = options.selectedStyle ?? null;
		this.repeat = options.repeat ?? false;
		this.isEditable = options.editable ?? true;
		this.isFreehand = options.freehand ?? false;
		this.text = {...defaultText, ...text};
		this.readout = new Readout(map, this.text, measurements);
		this.readout.units = units;
		this.label = new Label(map, this.readout);
		this.history = new History(historyLimit);
		this.shapes = options.shapes ?? new L.FeatureGroup().addTo(map);
		this.ownsShapes = !options.shapes;

		const container = map.getContainer();
		this.touchAction = container.style.touchAction;
		// without this role, screen readers would keep the arrow keys for themselves
		this.attributes = {role: 'application', 'aria-label': this.text.map, 'aria-description': this.text.drawKeys};
		this.handles = new Handles(map);
		const pane = map.getPane(PANE);
		pane?.setAttribute('role', 'application');
		pane?.setAttribute('aria-label', this.text.shapes);
		this.snapper = new Snapper(map, this.shapes);
		this.snapper.enabled = options.snap ?? true;
		this.snapper.others = options.snapTo ?? [];
		this.on('state', this.snapper.forget, this.snapper);
		this.editor = new Editor(this, this.handles);
		this.input = new Input(map, () => this.active?.tool ?? this.editor, () => this.fire('state'));
		this.keys = new Keys(container, (command, e) => this.run(command, e), () => !!this.active);

		map.on('layerremove', this.onLayerRemove, this);
		map.on('unload', this.destroy, this);
	}

	/** Removes the drawing from the map, with its toolbar and everything else that this added. */
	destroy(): void {
		this.stop();
		this.select(null);
		this.isEditable = false; // an app can do this in an event, and then a new shape would be selected right after that
		clearTimeout(this.timer);
		clearTimeout(this.pause);
		this.input.destroy();
		this.keys.destroy();
		this.editor.destroy();
		this.handles.destroy();
		this.snapper.destroy();
		this.label.destroy();
		this.map.off('layerremove', this.onLayerRemove, this);
		this.map.off('unload', this.destroy, this);
		if (this.ownsShapes) { this.shapes.remove(); }
		this.fire('destroy');
		this.off();
	}

	// Drawing

	/** The tool that's active: the type of shape that's being drawn, or `'cut'`, `'split'` or `'merge'`. */
	get tool(): ToolName | null { return this.active?.name ?? null; }

	/** Whether the drawing so far is a complete shape. */
	get canFinish(): boolean { return this.active?.tool.canFinish ?? false; }

	/** @internal */
	get drawing(): Tool | null { return this.active?.tool ?? null; }

	/** The words for something, from the texts. What an app has added can also have its own words instead of a name. @internal */
	say(name: string): string { return (this.text as {[name: string]: string | undefined})[name] ?? name; }

	/**
	 * Starts drawing a shape. The options are for the new layer, in addition to `shapeOptions`. If another drawing is
	 * complete, it's finished first.
	 *
	 * `'cut'`, `'split'` and `'merge'` change shapes that are there. If one is selected, it comes first: a cut that hits it
	 * leaves the others alone, and merging adds others to it.
	 */
	start<K extends ToolName>(tool: K, options?: ToolOptions[K]): this {
		const isShape = !isCombining(tool), type = shapeNamed(tool === 'cut' ? 'polygon' : isShape ? tool : 'line');
		if (!isShape && !this.isEditable) { return this; }
		const {isKeyboard} = this.input;
		this.leave();
		const marked = isShape ? [] : this.selected;
		this.select(null);
		this.map.closePopup();

		const active = {name: tool, type, options, marked};
		this.active = {...active, tool: this.toolFor(active)};
		this.mark(true);
		this.input.takeFocus(isKeyboard);
		this.keys.use();
		this.updateTouch();
		this.fire('tool', {tool});
		this.fire('state');
		if (isKeyboard && this.active && !this.active.tool.chooseNext) { this.showCross(); }
		return this;
	}

	private planFor({marked, name, options: more, type: shape}: Task): Plan {
		const {sizes = [], steps = []} = shape, style = isCombining(name) ? TOOL_STYLE : {};
		const options: {[name: string]: unknown} = {...style, ...this.shapeOptions[name], ...more};
		const isGiven = (size: string) => options[size] !== undefined;
		return {
			name,
			shape,
			options,
			hint: isCombining(name) ? `${name}Start` : undefined,
			marked,
			given: Object.fromEntries(sizes.filter(isGiven).map(size => [size, options[size]])),
			steps: steps.filter(({sets}) => !sets.length || !sets.every(isGiven))
		};
	}

	/** The tool that places the points of a shape. `placed` is there already when people come back to them. */
	private toolFor(task: Task, placed?: Placed): Tool {
		const {handles, map} = this, {marked, name, type} = task, plan = this.planFor(task);
		if (name === 'merge') { return new MergeTool(this, handles, marked[0]); }
		if (type.tool === 'path') {
			// at another zoom, the last sizes would be too small or too large
			const last = this.sizes[name], sizes = last && Math.abs(last.zoom - map.getZoom()) <= 2 ? last.sizes : {};
			return new PathTool(this, handles, plan, sizes, placed);
		}
		if (type.tool === 'text' && !('text' in plan.given)) { return new TextTool(this, handles, plan); }
		return plan.steps.length ? new DragTool(this, handles, plan) : new PointTool(this, handles, plan);
	}

	/** Goes on with another tool for the same shape. */
	private replaceTool(next: (active: Active) => Tool): void {
		const {active} = this;
		if (!active) { return; }
		active.tool.destroy();
		active.tool = next(active);
		this.input.again();
		this.fire('state');
	}

	/** Whether people draw lines by hand, by holding the button down or with a finger. Clicks still place single points. */
	get freehand(): boolean { return this.isFreehand; }

	set freehand(isOn: boolean) {
		this.isFreehand = isOn;
		this.fire('state');
	}

	/** Places a point, as if someone clicked there. */
	addPoint(latlng: LatLng): this {
		this.active?.tool.place(latlng);
		return this;
	}

	/**
	 * Completes the drawing. If the shape still needs a size, such as the width of a corridor, it goes on with that. Does
	 * nothing if there aren't enough points yet.
	 */
	finish(): this {
		const {active} = this;
		if (!active?.tool.canFinish) { return this; }
		const {tool} = active, form = copyForm(tool.form), plan = this.planFor(active);
		if (tool instanceof MergeTool) {
			this.stop().select(tool.main ?? null);
		} else if (isCombining(active.name)) {
			this.use(active, form);
		} else if (tool instanceof PathTool && plan.steps.length) {
			active.steps = tool.placed.steps;
			this.replaceTool(() => new DragTool(this, this.handles, plan, form));
		} else {
			this.complete(form);
		}
		return this;
	}

	/** Goes back from setting the sizes of a shape to placing its points. @internal */
	reopen(points: LatLng[]): void {
		this.replaceTool(active => this.toolFor(active, {points, steps: active.steps ?? [points.length]}));
	}

	/** Leaves the tool, but keeps the shape if it has all its points. Nothing is cut without asking for it. @internal */
	leave(): this { return (isCombining(this.tool) ? this : this.finish().finish()).stop(); }

	/** Leaves the drawing tool. An unfinished drawing is dropped. */
	stop(): this {
		if (this.active) {
			this.input.cancel();
			this.input.hideCross();
			this.active.tool.destroy();
			this.active = null;
			this.mark(false);
			this.updateTouch();
			this.fire('tool', {tool: null});
			this.fire('state');
		}
		return this;
	}

	/** Adds what was drawn. @internal */
	complete(form: Form): void {
		const {active} = this;
		if (!active) { return; }
		const {name, type} = active, {points: _, ...sizes} = form, layer = type.create(copyForm(form), this.planFor(active).options);
		this.sizes[name] = {sizes, zoom: this.map.getZoom()};
		this.next(active);
		this.addNew(layer);
	}

	/** What happens to a shape that someone has just drawn. @internal */
	protected addNew(layer: Layer): void {
		this.add(layer);
		this.selectNew(layer);
	}

	/** Cuts or splits shapes with what was drawn. */
	private use(active: Active, form: Form): void {
		const {name, tool, type} = active, layer = type.create(form), last = partsOf(form.points)[0].at(-1) as LatLng;
		const find = (layers: readonly Layer[]) => this.combiner[name as 'cut' | 'split'](layer, layers);
		const own = find(active.marked.filter(one => this.shapes.hasLayer(one))), step = own.length ? own : find(this.shapes.getLayers());
		if (!step.length) { // people can go on drawing
			const isTouch = !!tool.reading; // with a mouse, the label has shown that
			this.refuse(name === 'cut' ? this.text.cantCut : this.text.cantSplit, last, isTouch);
			return;
		}
		// if it was a single shape, people often go on with what's left of it
		const main = step.filter(({before}) => before).length === 1 ? step.find(({after}) => after)?.layer : undefined;
		active.marked = own.length && main ? [main] : [];
		this.next(active);
		this.commit(step);
		if (main) { this.selectNew(main); }
	}

	/** After a shape is done: starts with the next one, or leaves the tool. */
	private next(active: Active): void {
		const {repeat} = this;
		if (typeof repeat === 'boolean' ? repeat : repeat.includes(active.name)) {
			active.tool.destroy();
			active.tool = this.toolFor(active);
		} else {
			this.stop();
		}
	}

	/** Selects a new shape, unless the app has already started or selected something else. @internal */
	protected selectNew(layer: Layer): void {
		if (!this.active && !this.selected.length && this.shapes.hasLayer(layer)) { this.select(layer); }
	}

	/** Says why something can't be done. The message goes away by itself. @internal */
	refuse(problem: string, at: LatLng, touch: boolean): void {
		const {label} = this, reading = {problem};
		label.show(reading, at, touch);
		this.fire('measure', {measurements: reading});
		clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			if (label.reading === reading) { label.show(null); }
			this.fire('state');
		}, 3000);
	}

	// The keyboard

	/** What the keys do now, if people use them instead of a mouse. @internal */
	get keysHint(): string | null {
		const {active, editor, input, text} = this;
		if (active?.tool.chooseNext) { return input.hasMouse ? null : text.pickKeys; }
		return active ? input.hasCross ? text.drawKeys : null : editor.keysHint;
	}

	/** The arrow keys move the cross, or choose the next shape. With a mouse on the map, they pan it as always. */
	private move({key, shiftKey}: KeyboardEvent): boolean {
		const {active, input} = this, [x, y] = ARROWS[key] ?? [0, 0], step = STEPS[+shiftKey];
		if (!active) { return false; }
		if (active.tool.chooseNext) {
			active.tool.chooseNext(x + y);
			return true;
		}
		if (!input.step(x * step, y * step)) {
			if (input.hasMouse) { return false; }
			this.showCross();
		}
		clearTimeout(this.pause);
		this.pause = setTimeout(() => {
			const {label: {reading}, readout} = this;
			if (reading) { this.tell(reading.problem ?? readout.words(reading)); }
		}, PAUSE);
		return true;
	}

	/** Shows the cross at the last point, or else in the middle of the map. */
	private showCross(): void {
		const {active, input, map} = this;
		if (active) { input.aim(partsOf(active.tool.form.points)[0]?.at(-1) ?? map.getCenter()); }
	}

	/** Says something to people who use a screen reader. @internal */
	tell(words: string): void { this.fire('tell', {words}); }

	/** Marks the map as something that uses the keyboard in its own way, while that's so. If the app has named it, that stays. */
	private mark(isDrawing: boolean): void {
		const {attributes} = this, container = this.map.getContainer();
		if (isDrawing) {
			const names = Object.keys(attributes).filter(name => name === 'role' || !container.hasAttribute(name));
			this.replaced = names.map(name => [name, container.getAttribute(name)]);
			for (const name of names) { container.setAttribute(name, attributes[name]); }
		} else {
			for (const [name, value] of this.replaced) {
				if (value === null) { container.removeAttribute(name); } else { container.setAttribute(name, value); }
			}
		}
	}

	// Typing numbers

	/** The numbers that people can type now: those of the shape that's being drawn or of the selected one. @internal */
	get fields(): readonly Entry[] { return this.active ? this.active.tool.fields : this.editor.fields; }

	/** Uses what someone types into a field, or drops it. Returns `false` if the shape can't be like that. @internal */
	enter(name: string, value: number | Place | undefined): boolean {
		const to = typeof value === 'object' ? onScreenCopy(this.map, value) : value;
		return (this.active?.tool ?? this.editor).enter(name, to);
	}

	/** Enter in a field: goes on with what was typed. @internal */
	accept(): void {
		const {active, editor, map} = this, {isTyped, value} = this.fields.find(({unit}) => unit === 'position') ?? {};
		if (!active) {
			editor.settle();
			editor.reveal();
			return;
		}
		active.tool.accept();
		if (isTyped) { map.panInside(value as LatLng, {padding: [50, 50]}); }
		if (this.input.hasCross) { this.showCross(); } // the next point goes on from there
	}

	/** Someone has left a field: records what was typed about the selected shape. @internal */
	settle(): void {
		if (!this.active) { this.editor.settle(); }
	}

	/** Escape in a field: takes back what was typed. Returns `false` if there was nothing. @internal */
	reject(): boolean {
		const {active, editor, fields} = this, typed = fields.filter(field => field.isTyped);
		if (!active) { return editor.revert(); }
		for (const {name} of typed) { active.tool.enter(name, undefined); }
		return typed.length > 0;
	}

	// Snapping

	/** Whether points snap to corners and edges that are close, and to where they line up. Alt turns it off for a moment. */
	get snap(): boolean { return this.snapper.enabled; }

	set snap(isOn: boolean) {
		this.snapper.enabled = isOn;
		this.snapper.hide();
		this.fire('state');
	}

	/** Other layers to snap to, besides the drawn shapes. */
	get snapTo(): readonly Layer[] { return this.snapper.others; }

	set snapTo(layers: readonly Layer[]) {
		this.snapper.others = layers;
		this.snapper.forget();
	}

	// Selecting

	/** The selected shapes. For now, that's one at most. */
	get selected(): readonly Layer[] { return this.editor.layer ? [this.editor.layer] : []; }

	/** Whether shapes can be selected and edited. */
	get editable(): boolean { return this.isEditable; }

	set editable(isEditable: boolean) {
		if (!isEditable) { this.select(null); }
		this.isEditable = isEditable;
		this.fire('state');
	}

	/** The topmost area or line at a place, or the closest one. @internal */
	pathAt(point: Point, touch: boolean): Layer | null { return this.editor.pathAt(point, touch); }

	/** Selects a shape to edit it, or nothing. This leaves the drawing tool. */
	select(layer: Layer | null): this {
		if (layer && !(this.isEditable && this.shapes.hasLayer(layer) && shapeOf(layer))) { return this; }
		if (layer) {
			this.leave();
			this.keys.use();
		}
		if (layer !== this.editor.layer) {
			this.input.cancel();
			this.editor.select(layer);
			this.updateTouch();
			this.fire('select', {layers: this.selected});
			this.fire('state');
		}
		return this;
	}

	// Changing the drawing

	/** Adds a shape: a Leaflet layer or a GeoJSON feature. Returns the layer. */
	add(shape: Layer | Feature): Layer {
		const layer = shape instanceof L.Layer ? shape : layerFrom(shape, this.map, type => this.shapeOptions[type]);
		const type = layer && shapeOf(layer);
		if (!type || !hasEnoughPoints(layer, type)) {
			throw new Error(`This can't be edited. It has to be one of these shapes: ${shapeNames.join(', ')}.`);
		}
		if (!this.shapes.hasLayer(layer)) { this.commit([{layer, before: null, after: this.formOf(layer)}]); }
		return layer;
	}

	/** What a layer looks like now, to record a change. It's `null` for a layer that isn't a shape. @internal */
	formOf(layer: Layer): Form | null {
		const type = shapeOf(layer);
		return type ? copyForm(type.getForm(layer)) : null;
	}

	/** The type of a shape, or nothing for another layer. @internal */
	typeOf(layer: Layer): ShapeName | undefined { return shapeOf(layer)?.type; }

	private get combiner(): Combiner { return new Combiner(this.map, layer => ({...layer.options, ...this.editor.styleOf(layer)})); }

	/**
	 * Takes an area out of all shapes, or only out of these ones. The area is a layer or GeoJSON, and it isn't added to the
	 * drawing. Returns the shapes that this has changed or made.
	 *
	 * Polygons and lines are still the same layers. Other shapes become polygons or lines, which are new layers. If there are
	 * several pieces, the largest one replaces the shape, and the others are new.
	 */
	cut(area: Layer | Feature, layers?: readonly Layer[]): Layer[] {
		return this.combine(layers, (combiner, all) => combiner.cut(this.toLayer(area), all));
	}

	/** Divides all shapes that a line goes through, or only these ones. Returns the pieces. Otherwise, it's like `cut`. */
	split(line: Layer | Feature, layers?: readonly Layer[]): Layer[] {
		return this.combine(layers, (combiner, all) => combiner.split(this.toLayer(line), all));
	}

	/**
	 * Joins areas, or lines, to the first one of them, and returns that. Areas that don't touch each other become one shape
	 * with several parts. Lines are connected at the ends that are closest to each other.
	 */
	merge(layers: readonly Layer[]): Layer {
		return this.combine(layers, (combiner, all) => combiner.merge(all))[0];
	}

	private combine(layers: readonly Layer[] | undefined, stepFor: (combiner: Combiner, layers: readonly Layer[]) => Change[]): Layer[] {
		if (layers?.some(layer => !this.shapes.hasLayer(layer))) { throw new Error('This isn\'t one of the drawn shapes.'); }
		this.input.cancel();
		this.editor.settle();
		const step = stepFor(this.combiner, layers ?? this.shapes.getLayers());
		if (step.length) { this.commit(step); }
		return step.flatMap(({after, layer}) => after ? layer : []);
	}

	/** The layer for GeoJSON, or the layer itself. */
	private toLayer(shape: Layer | Feature): Layer {
		const layer = shape instanceof L.Layer ? shape : layerFrom(shape, this.map, () => undefined);
		if (!layer) { throw new Error('This isn\'t a layer or valid GeoJSON.'); }
		return layer;
	}

	/**
	 * Changes a shape, such as `draw.update(layer, {width: 500})`. That can be undone, and fires `update`. A rectangle, an
	 * ellipse and a circle keep their center.
	 */
	update(layer: Layer, {points, ...sizes}: ShapeChange): this {
		const type = this.shapes.hasLayer(layer) ? shapeOf(layer) : undefined;
		if (!type) { throw new Error('This isn\'t one of the drawn shapes.'); }
		const names = type.sizes ?? [], now = type.getForm(layer);
		const wrong = (name: string) => new Error(`This can't be the ${name}: ${sizes[name]}.`);
		for (const [name, size] of Object.entries(sizes)) {
			if (!names.includes(name)) {
				throw new Error(`"${name}" isn't a size of this shape. Its type is ${type.type}, and it has: ${['points', ...names].join(', ')}.`);
			}
			const isValid = name === 'text' ? typeof size === 'string' : Number.isFinite(size) &&
				(kindOf(name).unit !== 'length' || size as number > 0 || !!type.enter?.(now, name, size as number, this.map));
			if (!isValid) { throw wrong(name); }
			if (name !== 'text') { sizes[name] = inRange(name, size as number); }
		}

		this.input.cancel();
		this.editor.settle();
		const before = copyForm(type.getForm(layer)), moved = points ? {...before, points: pointsLike(before.points, points)} : before;
		const {maxPoints = Infinity, minPoints} = type;
		if (partsOf(moved.points).some(part => part.length < minPoints || part.length > maxPoints)) {
			throw new Error('These aren\'t the right number of points for this shape.');
		}
		const after = type.resize?.(moved, sizes, this.map) ?? moved;
		// some numbers depend on others: the outer radius has to be larger than the inner one, for example
		const mistake = type.fields?.(after, this.map).find(({name}) =>
			name in sizes && !type.enter?.(after, name, sizes[name] as number, this.map));
		if (mistake) { throw wrong(mistake.name); }
		if (!sameForm(before, after)) { this.commit([{layer, before, after}]); }
		return this;
	}

	/**
	 * Removes a shape. Without one, removes the marked corner of the selected shape, or else the shape itself. In the
	 * middle of a drag, that only takes back the drag.
	 */
	remove(layer: Layer | null = null): this {
		if (!layer) {
			if (this.input.cancel() || this.editor.removeCorner()) { return this; }
			layer = this.editor.layer;
		}
		this.removeAll(layer ? [layer] : []);
		return this;
	}

	/** Whether `remove` would remove a corner and not the whole shape. @internal */
	get canRemoveCorner(): boolean { return this.editor.canRemoveCorner; }

	/** Removes all shapes. */
	clear(): this {
		this.stop();
		this.removeAll(this.shapes.getLayers());
		return this;
	}

	private removeAll(layers: Layer[]): void {
		this.input.cancel();
		this.editor.settle();
		const step = layers.flatMap(layer => {
			const before = this.shapes.hasLayer(layer) && this.formOf(layer);
			return before ? {layer, before, after: null} : [];
		});
		if (step.length) { this.commit(step); }
	}

	get canUndo(): boolean { return this.active?.tool.canUndo || this.history.canUndo; }
	get canRedo(): boolean { return this.active?.tool.canRedo || this.history.canRedo; }

	/** Takes back the last change, or the last point while drawing. */
	undo(): this { return this.travel('undo'); }

	redo(): this { return this.travel('redo'); }

	private travel(way: 'undo' | 'redo'): this {
		if (this.input.cancel()) { return this; } // in the middle of a drag, only take back the drag
		this.editor.settle();

		const tool = this.active?.tool;
		if (way === 'undo' ? tool?.canUndo : tool?.canRedo) {
			tool?.[way]();
			return this;
		}
		const step = this.history[way]();
		if (step) {
			this.apply(step);
			if (!this.active) { // show what changed, if it's a single shape
				const [one, another] = step.length > 1 ? step.filter(({after}) => after) : step;
				this.select(another ? null : one?.layer ?? null);
			}
		}
		return this;
	}

	/** Makes changes that can be undone. Every change to the drawing comes through here. @internal */
	commit(step: Change[]): void {
		this.history.add(step);
		this.apply(step);
	}

	/** @internal */
	protected apply(step: Change[]): void {
		this.keys.use();
		const back = new Set<Layer>();
		for (const {layer, before, after} of step) {
			if (after) {
				shapeOf(layer)?.setForm(layer, copyForm(after));
				this.identify(layer);
				if (!before) {
					this.shapes.addLayer(layer);
					back.add(layer);
				}
			} else {
				this.shapes.removeLayer(layer);
			}
		}
		if (back.size) { this.restoreOrder(back); }
		if (step.some(change => change.layer === this.editor.layer)) { this.editor.refresh(); }
		if (this.active) { this.handles.refresh(); } // they can show what the tool changes

		this.fire('state');
		for (const {layer, before, after} of step) {
			this.notify(!before ? 'create' : after ? 'update' : 'remove', layer);
		}
	}

	/** Gives a shape what Leaflet's own `toGeoJSON` should write. @internal */
	protected identify(layer: Layer): void { identify(layer); }

	/** Someone starts to change a shape. @internal */
	begin(_layer: Layer): void {}

	/** All shapes, from the lowest to the topmost one. @internal */
	get ordered(): Layer[] { return inOrder(this.shapes.getLayers()); }

	/** Leaflet puts a layer that comes back on top. Others were above it, so they have to move up again. */
	private restoreOrder(back: Set<Layer>): void {
		const layers = this.ordered;
		for (const layer of layers.slice(layers.findIndex(l => back.has(l)) + 1)) { (layer as Path).bringToFront?.(); }
	}

	/** Tells the app about a shape. @internal */
	notify(event: 'create' | 'update' | 'remove' | 'change', layer: Layer): void {
		const type = shapeOf(layer);
		// `change` fires on every mouse move, so only do the work if someone wants to know
		if (type && this.listens(event)) { this.fire(event, {layer, shape: type.type, feature: featureOf(layer)}); }
	}

	// Measuring

	/** The size of a shape, in meters and square meters. A flat map, such as a floor plan, has its own units instead. */
	measure(layer: Layer): Measurements {
		const type = shapeOf(layer);
		return type ? type.measure(type.getForm(layer), this.map) : {};
	}

	/** The units that measurements show in: a system, or your own functions that turn meters into text. */
	get units(): UnitSystem | Partial<Units> { return this.readout.units; }

	set units(units: UnitSystem | Partial<Units>) {
		this.readout.units = units;
		this.label.update();
		this.fire('state');
	}

	// Saving and loading

	/** The shape with this id. */
	get(id: string | number): Layer | undefined {
		return this.shapes.getLayers().find(layer => idOf(layer) === id);
	}

	/**
	 * All shapes as GeoJSON. For other programs, `{outline: true}` turns shapes with sizes into polygons and lines that look
	 * the same: a corridor or a circle becomes a polygon, for example. These can't be edited as corridors and circles again.
	 */
	toGeoJSON({outline = false}: {outline?: boolean} = {}): ShapeCollection {
		const layers = this.ordered.filter(shapeOf);
		return {type: 'FeatureCollection', features: layers.map(layer => outline ? outlineOf(layer, this.map) : featureOf(layer))};
	}

	/** Replaces the drawing. This can't be undone, and fires no events. If the data isn't valid, nothing changes. */
	load(data: ShapeData): this {
		const features = featuresOf(data);
		const layers = features.flatMap((feature, i) => {
			try {
				return layerFrom(feature, this.map, type => this.shapeOptions[type]) ?? [];
			} catch (cause) {
				throw new Error(`Feature ${i + 1} of ${features.length} isn't valid GeoJSON.`, {cause});
			}
		});
		const skipped = features.length - layers.length;
		if (skipped) { console.warn(`leaflet-drawkit left out ${skipped} of ${features.length} features that it can't edit.`); }

		this.stop().select(null);
		this.shapes.clearLayers();
		for (const layer of layers) { this.shapes.addLayer(layer); }
		this.history.clear();
		this.fire('state');
		return this;
	}

	// The rest

	/** Sets the mouse cursor on the map and on shapes. It's a CSS name such as `crosshair`. @internal */
	setCursor(cursor: string | null): void {
		const {dataset, style} = this.map.getContainer();
		if (cursor === null) {
			delete dataset.ldkCursor;
			style.removeProperty('--ldk-cursor');
		} else if (dataset.ldkCursor !== cursor) {
			dataset.ldkCursor = cursor;
			style.setProperty('--ldk-cursor', cursor);
		}
	}

	/** Runs what a key asks for. Returns `false` if there was nothing to do. @internal */
	protected run(command: Command, e: KeyboardEvent): boolean {
		const {active, editor} = this, busy = !!active || !!editor.layer;
		const click = () => !!active && (active.tool.choose?.() ?? this.input.click());
		switch (command) {
			case 'undo':
			case 'redo': {
				const possible = command === 'undo' ? this.canUndo : this.canRedo;
				this[command]();
				return possible;
			}
			case 'digit':
				if (!this.listens('digit') || !this.fields.some(({group}) => active || this.readout.shows(group))) { return false; }
				this.fire('digit', {digit: e.key});
				return true;
			case 'move': return this.move(e);
			case 'place': return click();
			case 'finish':
				if (this.fields.some(field => field.isTyped)) { this.accept(); } else if (!click()) { this.finish(); }
				return !!active;
			case 'escape':
				if (this.input.cancel() || active && this.reject()) { return true; }
				this.stop();
				return !!active || editor.back();
			default: // Backspace or Delete
				if (active) {
					active.tool.undo();
				} else {
					this.remove();
				}
				return busy;
		}
	}

	/** While drawing and editing, a finger shouldn't also scroll the page. Leaflet allows that if dragging is off. */
	private updateTouch(): void {
		this.map.getContainer().style.touchAction = this.active || this.editor.layer ? 'none' : this.touchAction;
	}

	/** Something else can take a shape off the map as well. */
	private onLayerRemove({layer}: {layer?: Layer}): void {
		if (layer && layer === this.editor.layer) { this.select(null); }
	}
}

/** What a tool is for: a new shape, or changing others. */
interface Task {
	name: ToolName;
	/** What people draw. */
	type: ShapeType;
	options: object | undefined;
	/** The shapes that were selected, if it changes shapes. */
	marked: readonly Layer[];
}

interface Active extends Task {
	tool: Tool;
	/** How many points each step has added, while people set the sizes of the shape. */
	steps?: number[];
}

/** Whether a tool changes shapes that are there, and doesn't draw a new one. */
const isCombining = (name: ToolName | null): name is Exclude<ToolName, ShapeName> => name === 'cut' || name === 'split' || name === 'merge';

/** Points in the same structure as those that a shape has now. A marker has one, a line has a list, and a polygon has rings. */
function pointsLike(now: Points, points: ShapeChange['points']): Points {
	const isOne = !Array.isArray(points) || typeof points[0] === 'number', list = (isOne ? [points] : points) as LatLngExpression[];
	const isNested = Array.isArray(now) && Array.isArray(now[0]);
	const all = (isNested ? new L.Polygon(list) : new L.Polyline(list)).getLatLngs() as Points[];
	return Array.isArray(now) ? all : all[0];
}
