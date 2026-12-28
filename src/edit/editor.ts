import * as L from 'leaflet';
import type {CircleMarker, LatLng, Layer, Map as LeafletMap, Path, PathOptions, Point, Polyline} from 'leaflet';
import {canCombine} from '../combine.ts';
import type {Draw} from '../draw.ts';
import {copyForm, partsOf, removePoint, sameForm, type Form} from '../geo/points.ts';
import {edgeDistance, extentOf, isInside, type XY} from '../geo/screen.ts';
import type {Mode, Pointer} from '../input.ts';
import {ARROWS} from '../keys.ts';
import {onLayerClick, type LayerClick} from '../leaflet.ts';
import {crossesAt, rulesOf} from '../rules.ts';
import {hasValue, shapeOf, TextLabel, type Corner, type Measurements, type OnScreen, type ShapeType} from '../shapes/index.ts';
import {positionEntry, type Entry} from '../tools/tool.ts';
import {readingAt, type Reading} from '../ui/readout.ts';
import type {Around} from '../snap.ts';
import {cursorOf, type Handle, type Handles} from './handles.ts';
import {Picker} from './picker.ts';
import {Typing} from './typing.ts';

/** How far next to a line a press still counts, in pixels. */
const REACH = {mouse: 4, touch: 12};

/** With more points than this, a shape that's moved as a whole doesn't snap. */
const MANY = 50;

/** Selecting, moving and reshaping. This is what the pointer does when no drawing tool is active. */
export class Editor implements Mode {
	readonly exclusive = false;

	/** The selected shape. */
	layer: Layer | null = null;
	/** The handle that the arrow keys move. If it's a point of a line or a polygon, the delete button removes it. */
	corner: Corner | null = null;

	private type: ShapeType | null = null;
	/** Moves what the pointer has hold of. */
	private grab: ((to: Pointer) => void) | null = null;
	/** Whether the current press has selected the shape. */
	private isNew = false;
	/** While people type a text. */
	private typing: Typing | null = null;
	/** How it was before the current change, to record the change or to take it back. */
	private before: {form: Form; corner: Corner | null} | null = null;
	/** How many handles there were in each group when they were shown. */
	private counted = '';
	/** What `selectedStyle` has replaced in the options of the selected shape. */
	private ownStyle: () => PathOptions = () => ({});
	/** The last click that hit a shape. The map gets it too. */
	private clicked: unknown = null;
	private touch = false;
	private readonly picker: Picker;
	private readonly stopListening: () => void;

	constructor(private readonly draw: Draw, private readonly handles: Handles) {
		this.stopListening = onLayerClick(draw.shapes, e => { this.onShapeClick(e); });
		draw.map.on('click', this.onMapClick, this);

		const {button} = handles;
		button.addEventListener('focus', this.onFocus);
		button.addEventListener('blur', this.settle);
		button.addEventListener('keydown', this.onKeyDown);
		button.addEventListener('keyup', this.settle);
		button.addEventListener('click', this.onKeyClick);
		button.setAttribute('aria-description', draw.text.moveKeys);
		this.picker = new Picker(draw, this, handles);
	}

	destroy(): void {
		this.stopListening();
		this.picker.destroy();
		this.draw.map.off('click', this.onMapClick, this);
	}

	/** Shows handles on another shape, or on none. */
	select(layer: Layer | null): void {
		this.settle();
		if (this.layer instanceof L.Path) { this.layer.setStyle(this.ownStyle()); }
		this.layer = layer;
		this.type = layer && shapeOf(layer) || null;
		this.corner = null;
		this.ownStyle = restyle(layer, this.draw.selectedStyle);
		this.refresh();
	}

	/** What the arrow keys do, if they're for whole shapes now. */
	get keysHint(): string | null { return this.picker.hint; }

	/** What's different about the style of a shape while it isn't selected. */
	styleOf(layer: Layer): PathOptions { return layer === this.layer ? this.ownStyle() : {}; }

	/** Reads the shape again after it was changed elsewhere, for example by undoing. */
	refresh(): void {
		const {handles, layer, type} = this;
		if (!layer || !type) {
			const hadFocus = handles.button.matches(':focus');
			handles.hide();
			if (hadFocus) { this.draw.map.getContainer().focus({preventScroll: true}); }
			return;
		}
		const counted = `${this.names().map(group => group.length)}`;
		if (type.tool === 'point') {
			this.corner = {part: 0, index: 0}; // there's nothing to choose
		} else if (counted !== this.counted) {
			this.corner = null; // with other points, the same position could be another corner
		}
		this.counted = counted;
		handles.show(() => type.onScreen(layer, this.draw.map), {
			closed: type.closed, edges: type.edges, editing: true, marked: this.corner,
			maxPoints: rulesOf(layer).maxPoints || type.maxPoints
		});
		this.describe();
	}

	/** Goes one step back: from a corner to the whole shape, then to nothing. Returns `false` if nothing is selected. */
	back(): boolean {
		if (!this.layer) { return false; }
		if (this.corner && this.type?.tool !== 'point') {
			this.settle();
			this.mark(null);
			this.draw.map.getContainer().focus({preventScroll: true});
		} else {
			this.draw.select(null);
		}
		return true;
	}

	/** Chooses the handle for the keyboard and the delete button. */
	mark(corner: Corner | null): void {
		this.corner = corner;
		this.handles.mark(corner);
		this.describe();
	}

	/** The names of the handles, in their groups: first the points, and then the others. */
	private names(): (readonly string[])[] {
		const {layer, type} = this;
		if (!layer || !type) { return []; }
		return [...partsOf(type.getForm(layer).points).map(part => part.map(() => type.point)), ...type.handles ?? []];
	}

	/** Whether a handle is one of the points of the shape. */
	private isPoint({part}: Corner): boolean {
		const {layer, type} = this;
		return !!layer && !!type && part < partsOf(type.getForm(layer).points).length;
	}

	// Typing numbers

	/** What people can type about the selected shape: its sizes, and where the marked point is. */
	get fields(): Entry[] {
		const {draw: {map}, layer, place, type} = this;
		if (!layer || !type) { return []; }
		const form = type.getForm(layer), fields = type.fields?.(form, map).map(field => ({...field, isTyped: false})) ?? [];
		return place ? [...fields, {...positionEntry(undefined, partsOf(form.points)[place.part][place.index])}] : fields;
	}

	/** The point that people can type a position for. That's the marked one, or the only one that a marker or a text has. */
	private get place(): Corner | null {
		const {corner, type} = this;
		if (type?.tool === 'point' || type?.tool === 'text') { return {part: 0, index: 0}; }
		return corner && this.isPoint(corner) ? corner : null;
	}

	/** Changes the shape while someone types. Without a value, or with one that it can't have, it's as it was before that. */
	enter(name: string, value: number | LatLng | undefined): boolean {
		const {draw: {map}, layer, place, type} = this;
		if (!layer || !type) { return false; }
		this.begin();
		const {form, corner} = this.before ?? {form: type.getForm(layer), corner: null}, old = () => form;
		let next: {form: Form; corner: Corner | null} | null = null;
		if (typeof value === 'number') {
			const sized = type.enter?.(form, name, value, map);
			if (sized && hasValue(type.fields?.(sized, map) ?? [], name, value)) { next = {form: sized, corner}; }
		} else if (value && place) {
			const from = corner ?? place, moved = type.move(form, from, value, map);
			if (!this.isForbidden(moved.form, moved.corner, old, from)) { next = corner ? moved : {form: moved.form, corner}; }
		}
		this.set(next?.form ?? form, next ? next.corner : corner);
		this.changed();
		return !!next || value === undefined;
	}

	/** Takes back the current change. Returns `false` if there's none. */
	revert(): boolean {
		const isChanging = !!this.before;
		if (isChanging) { this.cancel(); }
		return isChanging;
	}

	/** Tells screen readers and the toolbar which handle is marked. */
	private describe(): void {
		const {draw, handles} = this, {part, index} = this.corner ?? {part: 0, index: 0}, names = this.names();
		const name = names[part]?.[index] ?? '';
		// handles with the same name are numbered, such as all points of a shape with several parts
		const number = [...names.slice(0, part).flat(), ...names[part]?.slice(0, index + 1) ?? []].filter(n => n === name).length;
		const total = names.flat().filter(n => n === name).length;
		const label = draw.say(name).replace('{number}', `${number}`).replace('{total}', `${total}`);
		handles.button.setAttribute('aria-label', label);
		draw.fire('state');
	}

	/** Removes the marked point. Returns `false` if there's none, or if the shape needs it. */
	removeCorner(): boolean {
		this.settle();
		const {corner, draw, layer, type} = this, without = this.withoutCorner();
		if (!corner || !layer || !type || !without) { return false; }

		const before = copyForm(type.getForm(layer)), count = (form: Form) => partsOf(form.points).length;
		if (count(before) === count(without.form) && this.isForbidden(without.form, without.corner, () => before, corner)) {
			draw.refuse(draw.text.crossing, draw.map.containerPointToLatLng(this.placeOf(corner)), this.touch);
			return true;
		}
		draw.commit([{layer, before, after: without.form}]);
		if (layer === this.layer) { this.mark(without.corner); }
		return true;
	}

	/** Whether `removeCorner` would remove something. */
	get canRemoveCorner(): boolean { return !!this.withoutCorner(); }

	/** The shape without the marked point, and which one to mark then. */
	private withoutCorner(): {form: Form; corner: Corner} | null {
		const {corner, layer, type} = this;
		if (!corner || !layer || type?.tool !== 'path' || !this.isPoint(corner)) { return null; }
		const form = copyForm(type.getForm(layer)), {points} = form;
		if (!removePoint(points, partsOf(points)[corner.part], corner.index, type)) { return null; }

		// the one before it, so that pressing Delete again goes on along the line
		const parts = partsOf(points), part = Math.min(corner.part, parts.length - 1), {length} = parts[part];
		return {form, corner: {part, index: Math.min((corner.index || (type.closed ? length : 1)) - 1, length - 1)}};
	}

	// The pointer

	press(p: Pointer): boolean {
		this.settle();
		this.touch = p.touch;
		this.grab = null;
		this.isNew = false;
		if (!this.draw.editable) { return false; }

		if (this.layer) { this.grab = this.grabAt(p); }
		if (!this.grab && !p.touch) { // a finger would move markers by accident, so it has to select them first
			const marker = this.markerAt(p);
			if (marker) {
				this.draw.select(marker);
				this.isNew = true;
				this.grab = this.grabAt(p);
			}
		}
		return !!this.grab;
	}

	/** What a press at a place would move. */
	private grabAt(p: Pointer): ((to: Pointer) => void) | null {
		const handle = this.handleAt(p);
		if (handle && this.type?.tool !== 'point') { return this.grabHandle(handle, p.point); }
		return handle || this.isOnShape(p) ? this.grabShape(p) : null;
	}

	drag(p: Pointer): void {
		if (!this.before) { this.draw.snapper.forget(); } // an app may have moved something in the meantime
		this.handles.hover(null);
		this.begin();
		this.grab?.(p);
	}

	drop(): void {
		this.grab = null;
		this.draw.label.show(null);
		this.draw.snapper.hide();
		this.settle();
	}

	cancel(): void {
		const {before, layer} = this;
		this.stopTyping();
		this.grab = this.before = null;
		this.draw.label.show(null);
		this.draw.snapper.hide();
		if (before && layer) {
			this.type?.setForm(layer, before.form);
			this.refresh();
			this.mark(before.corner);
			this.draw.notify('change', layer);
		}
	}

	tap(p: Pointer): boolean {
		const {layer, type} = this, {map} = this.draw;
		this.grab = null;
		// a click on the shape itself is also for the app, to open a popup for example
		if (!layer || !type || type.tool === 'point') { return !this.isOnShape(p); }

		const handle = this.handleAt(p);
		if (!handle) {
			this.mark(null);
			return !this.isNew && this.isOnShape(p) && this.startTyping();
		}
		if (handle.middle) {
			this.begin();
			this.set(type.move(type.getForm(layer), handle, map.containerPointToLatLng([handle.x, handle.y]), map).form);
			this.settle();
		}
		this.mark({part: handle.part, index: handle.index});
		this.handles.button.focus({preventScroll: true});
		this.hover(p.touch ? null : p);
		return !(layer instanceof L.LayerGroup && this.isOnShape(p)); // a click on one of its markers is a click on the group
	}

	hover(p: Pointer | null): void {
		const handle = p && this.handleAt(p);
		this.handles.hover(handle);
		this.draw.setCursor(handle ? cursorOf(handle) : p && this.isOnShape(p) ? 'move' : null);
	}

	menu(p: Pointer): boolean {
		const handle = this.handleAt(p);
		if (!handle || handle.middle || this.type?.tool !== 'path') { return false; }
		const {corner} = this;
		this.corner = {part: handle.part, index: handle.index};
		if (!this.removeCorner()) { this.corner = corner; }
		return true;
	}

	/** The handle within reach of the pointer. In a group of markers, each marker is the handle of its point. */
	private handleAt({point, target, touch}: Pointer): Handle | null {
		const {draw: {map}, handles, layer} = this, near = layer && handles.nearest(point, touch);
		if (near || !(layer instanceof L.LayerGroup)) { return near; }
		const element = elementAt(target, map), index = element ? elementsOf(layer).indexOf(element) : -1;
		if (index < 0) { return null; }
		const {x, y} = this.placeOf({part: 0, index});
		return {part: 0, index, x, y, kind: 'corner', middle: false};
	}

	/** A press that moves a handle. One in the middle of an edge becomes a corner. */
	private grabHandle(handle: Handle, from: Point): (to: Pointer) => void {
		const {draw} = this, {map} = draw, {kind, middle, x, y} = handle, start = map.containerPointToLatLng([x, y]);
		return ({free, lock, point, touch}) => {
			const {before, layer, type} = this;
			if (!before || !layer || !type) { return; }
			const at = map.containerPointToLatLng([point.x + x - from.x, point.y + y - from.y]);
			const to = kind === 'rotate' ? at : draw.snapper.place({free, latlng: at, lock, touch}, this.around(before.form, handle));
			const {form, corner} = type.move(before.form, handle, to, map, lock, type.getForm(layer));
			const old = () => middle ? type.move(before.form, handle, start, map).form : before.form;
			if (this.isForbidden(form, corner, old, handle)) {
				draw.label.show({problem: draw.text.crossing}, to, touch); // it stays where it was, until there's a better place
				return;
			}
			this.set(form, corner);
			draw.setCursor(kind === 'rotate' ? 'grabbing' : cursorOf({
				kind, angle: this.handles.screen?.handles[corner.part][corner.index].angle
			}));
			this.changed(corner, to, touch);
		};
	}

	/** What a handle can snap to, besides the other shapes. */
	private around({points}: Form, {kind, middle, part, index}: Handle): Around {
		const {layer, type} = this, isDirect = kind === 'edge' || kind === 'side';
		if (isDirect || kind === 'center' || type?.tool !== 'path') { return {layer, isDirect}; }
		const {closed, edges} = type, line = partsOf(points)[part], own = middle ? line : line.filter((_, i) => i !== index);
		const at = (i: number): LatLng | undefined => line[closed ? (i + line.length) % line.length : i];
		// the edges next to it that don't move: one before it, and one after it
		const after = middle ? index : index + 1, still = edges ? [[index - 2, index - 1], [after + 1, after]] : [];
		const lines = still.flatMap(([far, near]) => {
			const a = at(far), b = at(near);
			return a && b ? [{through: b, a, b}] : [];
		});
		return {layer, own, lines};
	}

	/** A press that moves the whole shape. */
	private grabShape(from: Pointer): (to: Pointer) => void {
		const {draw} = this, {map, snapper} = draw, start = map.project(from.latlng, 0);
		return ({free, latlng, lock, touch}) => {
			const {before, layer, type} = this;
			if (!before || !layer || !type) { return; }
			let way = map.project(latlng, 0).subtract(start), form = type.shift(before.form, way, map);
			const points = partsOf(form.points).flat(), add = (a: LatLng, b: LatLng) => {
				way = way.add(map.project(b, 0).subtract(map.project(a, 0)));
				form = type.shift(before.form, way, map);
			};
			if (points.length === 1) {
				add(points[0], snapper.place({free, latlng: points[0], lock, touch}, {layer}));
			} else if (!free && snapper.enabled && points.length <= MANY) {
				const hit = snapper.closest(points, touch, layer);
				if (hit) {
					const i = points.indexOf(hit.from);
					add(hit.from, hit.to);
					add(partsOf(form.points).flat()[i], hit.to); // a rectangle also gets its size back, which moves its corners a bit
				}
			}
			this.set(form);
			if (type.tool === 'point') { this.changed({part: 0, index: 0}, form.points as LatLng, touch); } else { this.changed(); }
		};
	}

	private onShapeClick({originalEvent, propagatedFrom}: LayerClick): void {
		if (!propagatedFrom || this.draw.tool) { return; }
		const {shapes} = this.draw;
		this.clicked = originalEvent;
		this.draw.select(shapes.hasLayer(propagatedFrom) ? propagatedFrom :
			shapes.getLayers().find(shape => shape instanceof L.LayerGroup && shape.hasLayer(propagatedFrom)) ?? null);
		// if it was a key and not a real click, the arrow keys should work next
		if (originalEvent?.detail === 0) { this.handles.button.focus({preventScroll: true}); }
	}

	private onMapClick(e: unknown): void {
		const {originalEvent, containerPoint} = e as {originalEvent?: Event; containerPoint?: Point};
		if (!containerPoint || originalEvent === this.clicked || this.draw.tool) { return; }
		this.draw.select(this.shapeNear(containerPoint));
	}

	/** The shape that's closest to a point, for clicks that just miss it. */
	private shapeNear(point: Point, isRight: (layer: Layer) => boolean = () => true): Layer | null {
		let best: Layer | null = null, bestDistance = this.touch ? REACH.touch : REACH.mouse;
		for (const {layer, screen: {closed, outline}, at} of this.pathsNear(point, bestDistance)) {
			if (!isRight(layer)) { continue; }
			const distance = edgeDistance(at, outline, closed) - thicknessOf(layer);
			if (distance <= bestDistance) { best = layer; bestDistance = distance; }
		}
		return best;
	}

	/** The topmost area or line at a point, or the closest one if there's none. */
	pathAt(point: Point, touch: boolean): Layer | null {
		this.touch = touch;
		const all = this.pathsNear(point, 0).filter(({layer}) => canCombine(layer)).reverse();
		return all.find(({at, layer, screen}) => isOn(layer, screen, at, 0))?.layer ?? this.shapeNear(point, canCombine);
	}

	/** Every shape around a point, except for markers: from the lowest to the topmost one. */
	private pathsNear(point: Point, reach: number): {layer: Path; type: ShapeType; screen: OnScreen; at: Point}[] {
		const {map, ordered} = this.draw, at = map.containerPointToLayerPoint(point), r = reach + 20; // lines can be wide too
		const around = new L.LatLngBounds(
			map.containerPointToLatLng(point.subtract([r, r])), map.containerPointToLatLng(point.add([r, r])));
		return ordered.flatMap(layer => {
			const type = shapeOf(layer);
			if (!type || !(layer instanceof L.Path) || !layer.options.interactive) { return []; }
			if (type.tool !== 'point' && !around.intersects((layer as unknown as Polyline).getBounds())) { return []; }
			return [{layer, type, screen: type.onScreen(layer, map), at}];
		});
	}

	/** Whether a press at this place would move the selected shape. */
	private isOnShape(p: Pointer): boolean {
		const {layer, type} = this, {map} = this.draw;
		if (!layer || !type) { return false; }

		// another shape or marker may be on top
		const element = elementAt(p.target, map), isOwn = !!element && elementsOf(layer).includes(element);
		if (!(layer instanceof L.Path) || element && !isOwn) { return isOwn; }

		// a shape that's larger than the map isn't something to move, but it often is in the way of panning
		const {screen} = this.handles, size = map.getSize();
		if (!screen) { return false; } // the map is zooming
		const extent = extentOf(screen.outline);
		if (extent.x > size.x || extent.y > size.y) { return false; }
		return isOn(layer, screen, map.containerPointToLayerPoint(p.point), p.touch ? REACH.touch : REACH.mouse);
	}

	/** The marker, dot or text under the mouse. */
	private markerAt({point, target}: Pointer): Layer | null {
		const {map, shapes} = this.draw, element = elementAt(target, map);
		const top = element ?
			shapes.getLayers().find(layer => elementsOf(layer).includes(element)) :
			// shapes on a canvas have no elements
			this.pathsNear(point, 0).reverse()
				.find(({layer, screen, at}) => !elementsOf(layer).length && isOn(layer, screen, at, 0))?.layer;
		return top && (!(top instanceof L.Path) || shapeOf(top)?.tool === 'point') ? top : null;
	}

	// The keyboard

	/** With Tab, the focus gets here without a handle being marked. */
	private onFocus = (): void => {
		if (!this.corner) { this.go({part: 0, index: 0}); }
	};

	private onKeyDown = (e: KeyboardEvent): void => {
		if (e.ctrlKey || e.metaKey || e.altKey) { return; }

		const arrow = ARROWS[e.key];
		if (arrow && this.corner) {
			const step = e.shiftKey ? 10 : 1;
			this.nudge(arrow[0] * step, arrow[1] * step);
		} else if (e.key !== 'Tab' || !this.tab(e.shiftKey ? -1 : 1)) {
			return;
		}
		e.preventDefault();
		e.stopPropagation(); // otherwise the arrow keys also pan the map
	};

	private nudge(x: number, y: number): void {
		const {corner, draw, layer, type} = this, {map} = draw;
		if (!corner || !layer || !type) { return; }
		this.begin();
		const old = type.getForm(layer), stepped = type.step?.(old, corner, x + y, map);
		if (stepped) {
			this.set(stepped);
		} else {
			const to = map.containerPointToLatLng(this.placeOf(corner).add([x, y])), moved = type.move(old, corner, to, map);
			if (this.isForbidden(moved.form, moved.corner, () => old, corner)) {
				draw.refuse(draw.text.crossing, to, false);
				return;
			}
			this.set(moved.form, moved.corner);
		}
		this.reveal();
		this.changed();
	}

	/** Moves the whole shape by some pixels. */
	shift(x: number, y: number): void {
		const {draw: {map}, layer, type} = this;
		if (!layer || !type) { return; }
		this.begin();
		this.set(type.shift(type.getForm(layer), new L.Point(x, y).divideBy(map.getZoomScale(map.getZoom(), 0)), map));
		this.changed();
	}

	/** Enter on a handle. On the middle of a text, it lets people change the text. */
	private onKeyClick = (e: Event): void => {
		e.stopPropagation(); // for the map, it would be a click next to the shape
		if (!this.corner?.part) { this.startTyping(); }
	};

	/** Marks the next or previous handle. Returns `false` at the end, to let the focus move on. */
	private tab(step: number): boolean {
		const all = this.names().flatMap((group, part) => group.map((_, index) => ({part, index})));
		const now = all.findIndex(c => c.part === this.corner?.part && c.index === this.corner.index);
		const next = all[now + step];
		if (next) { this.go(next); }
		return !!next;
	}

	private go(corner: Corner): void {
		const isNext = this.handles.button.matches(':focus') && !!this.corner;
		this.settle();
		this.mark(corner);
		this.reveal();
		// the button is the same one as before, and not every screen reader notices that it has another name now
		if (isNext) { this.draw.tell(this.handles.button.getAttribute('aria-label') ?? ''); }
	}

	/** Pans the map if the marked handle is outside of it. */
	reveal(): void {
		const {map} = this.draw;
		if (this.corner) { map.panInside(map.containerPointToLatLng(this.placeOf(this.corner)), {padding: [30, 30]}); }
	}

	/** Where a handle is, in pixels from the top left corner of the map. */
	private placeOf({part, index}: Corner): Point {
		const {layer, type} = this, {map} = this.draw;
		const {x, y} = layer && type?.onScreen(layer, map).handles[part][index] || {x: 0, y: 0};
		return map.layerPointToContainerPoint([x, y]);
	}

	/** Records the current change, unless the pointer is still dragging. For the keyboard, that's when a key goes up. */
	settle = (): void => {
		const {before, layer, type} = this, wasTyping = this.stopTyping();
		if (!before || !layer || !type || this.grab) { return; }
		this.before = null;
		const after = copyForm(type.getForm(layer));
		if (sameForm(before.form, after)) {
			this.draw.fire('state'); // it's done all the same
		} else { // a text without words is gone
			this.draw.commit([{layer, before: before.form, after: wasTyping && !after.text ? null : after}]);
		}
	};

	// Changing the shape

	/** Lets people change the selected text. Returns `false` if it's another shape. */
	private startTyping(): boolean {
		const {draw, handles, layer, type} = this;
		if (!(layer instanceof TextLabel) || !type) { return false; }
		handles.hide();
		this.typing = new Typing(layer, draw.text.text, text => {
			this.set({...type.getForm(layer), text});
			this.changed();
		}, isCanceled => { if (isCanceled) { this.cancel(); } else { this.settle(); } });
		this.begin(); // not before the handle has lost the focus, because that ends a change
		return true;
	}

	/** Returns whether people were typing. */
	private stopTyping(): boolean {
		const {typing} = this;
		this.typing = null;
		if (typing) {
			const hadFocus = typing.stop();
			this.refresh();
			if (hadFocus) {
				this.mark({part: 0, index: 0}); // the focus would do that too, but it would also record the change too early
				this.handles.button.focus({preventScroll: true});
			}
		}
		return !!typing;
	}

	/** Call this before changing anything. */
	private begin(): void {
		const {before, corner, layer, type} = this;
		if (before || !layer || !type) { return; }
		this.before = {form: copyForm(type.getForm(layer)), corner};
		this.draw.begin(layer);
	}

	/** Changes the shape, and marks the handle that was moved. */
	private set(form: Form, corner: Corner | null = this.corner): void {
		if (!this.layer) { return; }
		this.type?.setForm(this.layer, form);
		this.counted = `${this.names().map(group => group.length)}`;
		this.handles.refresh();
		if (corner?.part !== this.corner?.part || corner?.index !== this.corner?.index) { this.mark(corner); }
	}

	/**
	 * Whether a change makes edges cross, and a rule forbids that. Where they crossed before, it can't get worse.
	 * `to` and `from` are the point that was moved, after and before that.
	 */
	private isForbidden(form: Form, to: Corner, old: () => Form, from: Corner): boolean {
		const {layer, type} = this, {map} = this.draw;
		if (!layer || !type?.edges || !this.isPoint(from) || rulesOf(layer).allowSelfIntersection !== false) { return false; }
		return crossesAt(partsOf(form.points), to, type.closed, map) && !crossesAt(partsOf(old().points), from, type.closed, map);
	}

	/** Shows the new size and tells the app. During a drag, that's many times. `corner` is the handle that is moving. */
	private changed(corner?: Corner, at?: LatLng, touch = false): void {
		const {draw, handles: {button}, layer} = this;
		if (!layer) { return; }
		if (corner && !button.matches(':focus')) { button.focus({preventScroll: true}); } // the arrow keys can go on from there
		if (draw.readout.names.length) {
			const measurements = draw.measure(layer);
			draw.fire('measure', {measurements});
			if (corner && at) { draw.label.show(this.reading(corner, measurements, at), at, touch); }
		}
		draw.notify('change', layer);
	}

	/** What to show next to a handle that is moving. */
	private reading(corner: Corner, size: Measurements, position: LatLng): Reading {
		const {handles, layer, type} = this, {part, index} = corner;
		const parts = layer && type ? partsOf(type.getForm(layer).points) : [], points = parts[part];
		if (!layer || !type?.edges || !points) { // with Shift, a corner of a rectangle isn't where the pointer is
			return readingAt(handles.screen?.handles[part][index].kind ?? 'corner', size, points?.[index] ?? position);
		}

		const before = points[index - 1] ?? (type.closed ? points[points.length - 1] : undefined);
		const after = points[index + 1] ?? (type.closed ? points[0] : undefined);
		const segment = [before, after].flatMap(p => p ? [this.draw.map.distance(p, position)] : []);
		// with a single edge, the length of the whole shape would say the same again
		return {...parts.length > 1 || points.length > 2 ? size : {}, segment, position};
	}
}

/** Changes how a selected shape looks. Returns a function for the style to go back to, without what the app changed since then. */
function restyle(layer: Layer | null, style: PathOptions | null): () => PathOptions {
	if (!style || !(layer instanceof L.Path)) { return () => ({}); }
	const names = Object.keys(style) as (keyof PathOptions)[], ours = {...style}, {options} = layer as {options: PathOptions};
	const old = Object.fromEntries(names.map(name => [name, options[name]]));
	layer.setStyle(ours);
	return () => Object.fromEntries(names.filter(name => options[name] === ours[name]).map(name => [name, old[name]]));
}

/** The element of the shape or marker under the pointer. Shapes on a canvas have none. */
function elementAt(target: Element, map: LeafletMap): Element | null {
	const element = target.closest('.leaflet-interactive');
	return element === map.getContainer() || element instanceof HTMLCanvasElement ? null : element;
}

/** The elements of a shape. A group of markers has several. */
function elementsOf(layer: Layer): Element[] {
	return layer instanceof L.LayerGroup ? layer.getLayers().flatMap(elementsOf) : [(layer as Path).getElement?.() ?? []].flat();
}

/** Whether a point is on a shape, or not further away than `reach`. */
function isOn(layer: Path, {closed, outline}: OnScreen, at: XY, reach: number): boolean {
	const {fill, fillRule} = layer.options;
	return !!fill && isInside(at, outline, fillRule === 'nonzero') || edgeDistance(at, outline, closed) <= thicknessOf(layer) + reach;
}

/** How far a shape is painted beyond its outline. For a dot, the outline is only its center. */
function thicknessOf(layer: Path): number {
	const {stroke, weight = 0} = layer.options, radius = shapeOf(layer)?.tool === 'point' ? (layer as CircleMarker).getRadius() : 0;
	return radius + (stroke === false ? 0 : weight / 2);
}
