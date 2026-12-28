import * as L from 'leaflet';
import type {Layer, Map as LeafletMap, Point} from 'leaflet';
import type {Draw} from '../draw.ts';
import {partsOf} from '../geo/points.ts';
import {ARROWS} from '../keys.ts';
import {marksOf, shapeOf} from '../shapes/index.ts';
import type {Editor} from './editor.ts';
import type {Handles} from './handles.ts';

/** How much of a shape has to be on the map, in pixels. */
const MARGIN = 20;

/**
 * A stop for the Tab key on the map. The arrow keys choose a shape there, and Enter selects it. If one is selected, this
 * comes after its handles, and the arrow keys move all of it.
 */
export class Picker {
	private readonly button = document.createElement('button');
	/** The shape that it's on, or was on last. */
	private layer: Layer | null = null;

	constructor(private readonly draw: Draw, private readonly editor: Editor, private readonly handles: Handles) {
		const {button} = this, {map} = draw;
		button.className = 'ldk-picker';
		button.type = 'button';
		handles.button.after(button);
		button.addEventListener('focus', this.onFocus);
		button.addEventListener('blur', this.onBlur);
		button.addEventListener('keydown', this.onKeyDown);
		button.addEventListener('keyup', editor.settle);
		button.addEventListener('click', this.onClick);
		draw.on('state', this.update, this);
		map.on('moveend', this.place, this);
		this.update();
	}

	destroy(): void {
		this.draw.off('state', this.update, this);
		this.draw.map.off('moveend', this.place, this);
		this.button.remove();
	}

	private get hasFocus(): boolean { return this.button.matches(':focus'); }

	/** What the arrow keys do here, if it has the focus. */
	get hint(): string | null {
		const {draw: {text}, editor, hasFocus} = this;
		return hasFocus ? editor.layer ? text.moveKeys : text.pickKeys : null;
	}

	private update(): void {
		const {button, draw, editor, hasFocus} = this, {editable, map, shapes, text, tool} = draw, {layer: selected} = editor;
		if (selected || !this.layer || !shapes.hasLayer(this.layer)) { this.layer = selected ?? draw.ordered[0] ?? null; }
		const {layer} = this, type = layer && shapeOf(layer);
		// with a single point, the handle there moves everything
		const isWhole = !!selected && !!type && partsOf(type.getForm(selected).points).flat().length > 1;
		button.hidden = !type || !editable || !!tool || !!selected && !isWhole;
		if (button.hidden) {
			if (hasFocus) { map.getContainer().focus({preventScroll: true}); }
			return;
		}
		button.setAttribute('aria-label', isWhole ? text.whole : nameOf(layer as Layer, draw.ordered, draw));
		button.setAttribute('aria-description', isWhole ? text.moveKeys : text.pickKeys);
		if (hasFocus) { this.show(); }
	}

	/** Shows which shape it's on. The handles of a selected one do that already. */
	private show(): void {
		const {draw: {map}, editor, handles, layer} = this;
		if (!layer) { return; }
		if (!editor.layer) {
			handles.show(() => ({outline: [], closed: true, handles: [], marks: marksOf([layer], map)}),
				{closed: true, edges: false, editing: false, marked: null});
		}
		this.place();
	}

	/** Without the focus, it's in the middle of the map. Otherwise, the browser would scroll there when it gets the focus. */
	private place(): void {
		const {button, draw: {map}, hasFocus, layer} = this;
		const at = hasFocus && layer ? boxOf(layer, map).getCenter() : map.containerPointToLayerPoint(map.getSize().divideBy(2));
		L.DomUtil.setPosition(button, (at as Point).round());
	}

	private onFocus = (): void => {
		const {draw, editor, layer} = this;
		if (editor.layer) { editor.mark(null); } // so that Delete is for the whole shape
		if (layer) { reveal(layer, draw.map); }
		draw.fire('state');
	};

	private onBlur = (): void => {
		const {draw, editor, handles} = this;
		editor.settle();
		if (!editor.layer && !draw.tool) { handles.hide(); }
		draw.fire('state');
	};

	private onKeyDown = (e: KeyboardEvent): void => {
		const {draw, editor} = this, [x, y] = ARROWS[e.key] ?? [0, 0], step = e.shiftKey ? 10 : 1;
		if (!x && !y || e.ctrlKey || e.metaKey || e.altKey) { return; }
		e.preventDefault();
		e.stopPropagation(); // otherwise the arrow keys also pan the map
		if (editor.layer) {
			editor.shift(x * step, y * step);
			this.place();
			return;
		}
		this.layer = neighborOf(this.layer, draw.ordered.filter(shapeOf), x + y);
		if (this.layer) { reveal(this.layer, draw.map); }
		draw.fire('state');
		draw.tell(this.button.getAttribute('aria-label') ?? '');
	};

	private onClick = (e: Event): void => {
		e.stopPropagation(); // for the map, it would be a click next to the shape
		const {draw, editor, handles, layer} = this;
		if (editor.layer) { return; }
		draw.select(layer);
		if (editor.layer) { handles.button.focus({preventScroll: true}); }
	};
}

/** The next or the previous shape. After the last one, it starts again. */
export function neighborOf(layer: Layer | null, all: readonly Layer[], by: number): Layer | null {
	const now = layer ? all.indexOf(layer) : -1;
	return all[now < 0 ? by > 0 ? 0 : all.length - 1 : (now + by + all.length) % all.length] ?? null;
}

/** What to call a shape, such as "Polygon, 2 of 5". */
export function nameOf(layer: Layer, all: readonly Layer[], draw: Draw): string {
	const {label, type = ''} = shapeOf(layer) ?? {};
	return draw.text.shape.replace('{shape}', draw.say(label ?? type)).replace('{number}', `${all.indexOf(layer) + 1}`)
		.replace('{total}', `${all.length}`);
}

/** Pans the map if a shape is outside of it. */
export function reveal(layer: Layer, map: LeafletMap): void {
	const box = boxOf(layer, map), corner = map.containerPointToLayerPoint([MARGIN, MARGIN]);
	const view = new L.Bounds(corner, corner.add(map.getSize()).subtract([2 * MARGIN, 2 * MARGIN]));
	if (!view.intersects(box)) { map.panInside(map.layerPointToLatLng(box.getCenter()), {padding: [100, 100]}); }
}

/** The part of the map pane that a shape takes up. */
function boxOf(layer: Layer, map: LeafletMap): L.Bounds {
	const {handles = [], outline = []} = shapeOf(layer)?.onScreen(layer, map) ?? {}, points = outline.flat();
	return new L.Bounds((points.length ? points : handles.flat()).map(({x, y}) => new L.Point(x, y)));
}
