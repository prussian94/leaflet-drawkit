import * as L from 'leaflet';
import type {LatLng, Layer, Path, Renderer} from 'leaflet';
import type {Draw} from '../draw.ts';
import {PANE, type Handles} from '../edit/handles.ts';
import type {Form} from '../geo/points.ts';
import {marksOf} from '../shapes/index.ts';
import type {Plan} from './tool.ts';

/** What drawing tools show of an unfinished shape. It's a real layer, so it looks the same as the finished one. */
export class Draft {
	layer: Layer | null = null;
	private form: Form | null = null;
	/** Leaflet makes one for our pane, and wouldn't remove it. */
	private renderer: Renderer | null = null;
	/** Shows where the next point would go. */
	private readonly dot = document.createElement('div');
	/** The shape's own color, while it has another one because something is wrong. */
	private color: string | undefined;

	constructor(private readonly draw: Draw, private readonly handles: Handles, private readonly plan: Plan) {
		this.dot.className = 'ldk-next';
		this.dot.hidden = true;
		draw.map.getPane(PANE)?.append(this.dot);
		draw.setCursor('crosshair');
	}

	destroy(): void {
		this.show(null);
		this.handles.hide();
		this.renderer?.remove();
		this.dot.remove();
		this.draw.label.show(null);
		this.draw.snapper.hide();
		this.draw.setCursor(null);
	}

	/** Shows the shape so far, or none. */
	show(form: Form | null): void {
		const {draw: {map}, layer, plan: {options, shape}} = this;
		this.form = form;
		if (form && layer) {
			shape.setForm(layer, form);
		} else if (form) {
			this.layer = shape.create(form, {...options, interactive: false, pane: PANE, renderer: undefined}).addTo(map);
			if (this.layer instanceof L.Path) { this.renderer = map.getRenderer(this.layer); }
		} else {
			layer?.remove();
			this.layer = null;
			this.color = undefined;
		}
		if (shape.guides) { this.handles.refresh(); }
	}

	/** Shows the points that were placed, and the thin lines that show what the shape is made from. */
	points(points: readonly LatLng[]): void {
		const {draw: {map, shapes}, handles, plan: {marked, shape: {closed, guides}}} = this;
		if (!points.length && !marked.length) {
			handles.hide();
			return;
		}
		handles.show(() => {
			const onScreen = (line: readonly LatLng[]) => line.map(p => map.latLngToLayerPoint(p)), places = [onScreen(points)];
			return {
				outline: places, closed, handles: places,
				guides: this.form ? guides?.(this.form, map).map(onScreen) : undefined,
				marks: marksOf(marked.filter(layer => shapes.hasLayer(layer)), map)
			};
		}, {closed, edges: false, editing: false, marked: null});
	}

	/** Shows where the next point would go, and whether it can go there. */
	next(place: LatLng | null, isWrong = false): void {
		const {dot} = this, layer = this.layer as Path | null;
		dot.hidden = !place;
		if (place) { L.DomUtil.setPosition(dot, this.draw.map.latLngToLayerPoint(place)); }

		if (dot.classList.toggle('ldk-wrong', isWrong) && this.color === undefined) {
			this.color = layer?.options.color;
			layer?.setStyle({color: getComputedStyle(dot).borderTopColor});
		} else if (!isWrong && this.color !== undefined) {
			layer?.setStyle({color: this.color});
			this.color = undefined;
		}
	}
}
