import type {LatLng, Layer, Point} from 'leaflet';
import {canCombine} from '../combine.ts';
import type {Draw} from '../draw.ts';
import type {Handles} from '../edit/handles.ts';
import {nameOf, neighborOf, reveal} from '../edit/picker.ts';
import type {Form} from '../geo/points.ts';
import type {Pointer} from '../input.ts';
import {marksOf, shapeOf} from '../shapes/index.ts';
import type {Tool} from './tool.ts';

/** Joins shapes: one click chooses the first one, and each click on another one adds that to it. */
export class MergeTool implements Tool {
	readonly exclusive = true;
	readonly isOpen = true;
	readonly canFinish = true;
	readonly form: Form = {points: []};
	/** Each shape is a step of its own, and the drawing knows how to undo that. */
	readonly canUndo = false;
	readonly canRedo = false;
	readonly reading = null;
	readonly fields = [];

	/** The first shape, and what it became with each one that was added. Undoing brings back the one before. */
	private readonly steps: Layer[] = [];
	/** The shape under the mouse, or the one that the arrow keys have chosen. */
	private hovered: Layer | null = null;
	private isChosen = false;

	constructor(private readonly draw: Draw, private readonly handles: Handles, first?: Layer) {
		if (first && canCombine(first)) { this.steps.push(first); }
		handles.show(() => {
			const {hovered, main} = this, layers = new Set([main, hovered].flatMap(layer => layer && draw.shapes.hasLayer(layer) ? layer : []));
			return {outline: [], closed: true, handles: [], marks: marksOf([...layers], draw.map)};
		}, {closed: true, edges: false, editing: false, marked: null});
	}

	destroy(): void {
		this.handles.hide();
		this.draw.label.show(null);
		this.draw.setCursor(null);
	}

	get hint(): string { return this.main ? 'mergeNext' : 'mergeFirst'; }

	/** The shape that others are added to. */
	get main(): Layer | undefined { return this.steps.filter(layer => this.draw.shapes.hasLayer(layer)).at(-1); }

	undo(): void {}
	redo(): void {}
	accept(): void {}
	enter(): boolean { return false; }

	place(latlng: LatLng): void { this.chooseAt(this.draw.map.latLngToContainerPoint(latlng), latlng, false); }

	tap(p: Pointer): boolean {
		this.chooseAt(p.point, p.latlng, p.touch);
		return true;
	}

	hover(p: Pointer | null): void {
		const hovered = p && this.draw.pathAt(p.point, p.touch), wasChosen = this.isChosen;
		if (hovered === this.hovered) { return; }
		this.isChosen = false;
		this.hovered = hovered;
		this.draw.setCursor(hovered ? 'pointer' : null);
		this.handles.refresh();
		if (wasChosen) { this.draw.fire('state'); }
	}

	chooseNext(by: number): void {
		const {draw, main} = this;
		const all = draw.ordered.filter(layer => layer !== main && canCombine(layer) && (!main || this.isArea(main) === this.isArea(layer)));
		this.hovered = neighborOf(this.isChosen ? this.hovered : null, all, by);
		this.isChosen = !!this.hovered;
		if (!this.hovered) { return; }
		reveal(this.hovered, draw.map);
		this.handles.refresh();
		draw.tell(nameOf(this.hovered, all, draw));
	}

	choose(): boolean {
		const {hovered, isChosen} = this;
		if (!hovered || !isChosen) { return false; }
		this.hovered = null;
		this.isChosen = false;
		this.add(hovered);
		return true;
	}

	private chooseAt(point: Point, latlng: LatLng, touch: boolean): void {
		const {draw, main} = this, layer = draw.pathAt(point, touch);
		if (!layer || layer === main) { return; }
		if (main && this.isArea(main) !== this.isArea(layer)) {
			draw.refuse(draw.text.cantMerge, latlng, touch);
			return;
		}
		this.add(layer);
	}

	/** Takes a shape as the first one, or joins it to that. */
	private add(layer: Layer): void {
		const {draw, main, steps} = this;
		steps.push(main ? draw.merge([main, layer]) : layer);
		this.handles.refresh();
		draw.fire('state');
	}

	private isArea(layer: Layer): boolean {
		const type = shapeOf(layer);
		return !!type && (type.outline?.(type.getForm(layer), this.draw.map) ?? type).closed;
	}
}
