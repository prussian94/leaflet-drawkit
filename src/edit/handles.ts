import * as L from 'leaflet';
import type {Map as LeafletMap, Point} from 'leaflet';
import {RADIANS} from '../geo/angle.ts';
import {Declutter, type XY} from '../geo/screen.ts';
import {isCoarse} from '../input.ts';
import type {Corner, HandleKind, HandlePlace, OnScreen} from '../shapes/index.ts';

export interface Handle extends Corner, HandlePlace {
	kind: HandleKind;
	/** Halfway along an edge. Dragging it adds a corner, which gets this handle's position. */
	middle: boolean;
}

/** Which handles to show. */
export interface HandleOptions {
	/** Whether the last point of each part connects to its first. */
	closed: boolean;
	/** Whether there are edges between its points. */
	edges: boolean;
	/** Adds the handles in the middle of the edges, and the button. */
	editing: boolean;
	marked: Corner | null;
	/** Lines and rings with this many points have no handles for adding another one. */
	maxPoints?: number;
}

/** The pane of the map for handles and unfinished drawings: above all shapes, below popups. */
export const PANE = 'drawkit';

/** Edges shorter than this have no handle in the middle. */
const MIN_EDGE = 32;
/** How close the pointer has to be. */
const REACH = {mouse: 10, touch: 22};
/** Makes a middle count as further away, so that a corner next to it is easier to get. */
const MIDDLE_HANDICAP = 4;

const RESIZE = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];

/** The mouse cursor over a handle. */
export function cursorOf({kind, angle}: {kind: HandleKind; angle?: number}): string {
	if (kind === 'rotate') { return 'grab'; }
	return angle === undefined ? 'move' : RESIZE[Math.round(angle / 45) & 3];
}

/**
 * Shows the handles of a shape. They're painted on one canvas, because a page element for each corner makes large
 * shapes slow. Only the marked handle is a real element, for the keyboard and for screen readers.
 */
export class Handles {
	/** The marked handle. */
	readonly button = document.createElement('button');

	/**
	 * Where the shape is, or nothing while the map zooms. It's relative to the map pane, so panning the map doesn't
	 * change it.
	 */
	screen: OnScreen | null = null;

	private readonly canvas = document.createElement('canvas');
	/** Pictures of handles, by how they look. */
	private readonly dots = new Map<string, HTMLCanvasElement>();
	/** Works out where the shape is. */
	private look: (() => OnScreen) | null = null;
	private options: HandleOptions = {closed: false, edges: false, editing: false, marked: null};
	private accent = '';
	private light = '';
	private hovered: Handle | null = null;
	/** What's painted now. */
	private shown: Declutter<Handle> | null = null;
	/** The zoom and pixel origin that `screen` was worked out for. */
	private view = '';
	private ready = false;
	private readonly radius = isCoarse() ? 7 : 5;
	/** No two handles are closer than this, so that they don't touch each other. */
	private readonly gap = 3 * this.radius;

	constructor(private readonly map: LeafletMap) {
		const {button, canvas} = this;
		canvas.className = 'ldk-handles';
		button.className = 'ldk-handle';
		button.type = 'button';
		canvas.setAttribute('aria-hidden', 'true');
		canvas.hidden = button.hidden = true;
		const pane = map.getPane(PANE) ?? map.createPane(PANE);
		pane.append(canvas, button);
		// what's on top is up to the CSS, but Tab goes through the page in this order: from a shape to its handles, then to markers
		map.getPanes().overlayPane.after(pane);

		map.on('move', this.update, this); // at the end of a zoom too
		map.on('resize', this.update, this);
		map.on('zoomanim', this.pause, this);
		map.whenReady(() => { this.ready = true; this.update(); });
	}

	destroy(): void {
		this.map.off('move', this.update, this);
		this.map.off('resize', this.update, this);
		this.map.off('zoomanim', this.pause, this);
		this.canvas.remove();
		this.button.remove();
	}

	/** Shows the handles of a shape. `look` says where it is, and is asked again whenever the map zooms. */
	show(look: () => OnScreen, options: HandleOptions): void {
		const style = getComputedStyle(this.canvas);
		this.accent = style.color;
		this.light = style.caretColor;
		this.options = options;
		this.look = look;
		this.refresh();
	}

	/** Call this after the shape changed. */
	refresh(): void {
		this.view = '';
		this.update();
	}

	hide(): void {
		this.look = null;
		this.pause();
	}

	/** Marks a handle and moves the button there. */
	mark(corner: Corner | null): void {
		const {marked} = this.options;
		if (corner?.part === marked?.part && corner?.index === marked?.index) { return; }
		this.options = {...this.options, marked: corner};
		this.update();
	}

	/** Shows that the mouse is close enough to a handle to use it. */
	hover(handle: Handle | null): void {
		const old = this.hovered;
		if (old?.part === handle?.part && old?.index === handle?.index && old?.middle === handle?.middle) { return; }
		this.hovered = handle;
		this.update();
	}

	/** The handle within reach of a point on the map. */
	nearest(point: XY, touch: boolean): Handle | null {
		return this.shown?.nearest(point, touch ? REACH.touch : REACH.mouse, h => h.middle ? MIDDLE_HANDICAP : 0) ?? null;
	}

	/** Hides the handles while the map zooms. They would grow and shrink with it. */
	private pause(): void {
		this.screen = null;
		this.view = '';
		this.shown = null;
		this.canvas.hidden = this.button.hidden = true;
	}

	private update(): void {
		const {map, look} = this;
		if (!this.ready || !look) { return; }

		const origin = map.getPixelOrigin(), view = `${map.getZoom()} ${origin.x} ${origin.y}`;
		if (view !== this.view || !this.screen) {
			this.view = view;
			this.screen = look();
		}
		const corner = map.containerPointToLayerPoint([0, 0]), size = map.getSize(), {editing, marked} = this.options;
		this.shown = this.pick(this.screen, corner, size);
		this.paint(corner, size);

		// with nothing marked it's on the first handle, so that Tab can reach it
		const {part, index} = marked ?? {part: 0, index: 0}, at = editing ? this.screen.handles[part]?.[index] : undefined;
		this.button.hidden = !at;
		if (at) { L.DomUtil.setPosition(this.button, new L.Point(at.x, at.y).round()); }
	}

	/** Chooses the handles to show, the most useful ones first. */
	private pick({handles}: OnScreen, corner: Point, size: Point): Declutter<Handle> {
		const {gap} = this, {closed, edges, editing, marked, maxPoints = Infinity} = this.options;
		const shown = new Declutter<Handle>(gap, size);
		const add = (at: HandlePlace, part: number, index: number, middle = false) => {
			const x = at.x - corner.x, y = at.y - corner.y;
			if (!at.hidden && x > -gap && y > -gap && x < size.x + gap && y < size.y + gap) {
				const stem = at.stem && {x: at.stem.x - corner.x, y: at.stem.y - corner.y};
				shown.add({x, y, part, index, middle, kind: at.kind ?? 'corner', angle: at.angle, stem});
			}
		};

		const active = marked && handles[marked.part]?.[marked.index];
		if (active) { add(active, marked.part, marked.index); }

		if (!closed || !editing) { // the ends of a line, or of a drawing, where a click finishes it
			handles.forEach((part, i) => {
				if (part.length) {
					add(part[part.length - 1], i, part.length - 1);
					add(part[0], i, 0);
				}
			});
		}
		handles.forEach((part, i) => part.forEach((p, j) => add(p, i, j)));

		if (editing && edges) {
			handles.forEach((part, i) => {
				if (part[0]?.kind || part.length >= maxPoints) { return; }
				for (let j = closed ? 0 : 1; j < part.length; j++) {
					const a = part[(j || part.length) - 1], b = part[j];
					if (Math.hypot(a.x - b.x, a.y - b.y) >= MIN_EDGE) {
						add({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}, i, j || part.length, true);
					}
				}
			});
		}
		return shown;
	}

	private paint(corner: Point, size: Point): void {
		const {canvas, radius, accent, light, hovered} = this, {marked} = this.options;
		const ctx = canvas.getContext('2d');
		if (!ctx || !this.shown) { return; }

		const scale = devicePixelRatio, width = Math.round(size.x * scale), height = Math.round(size.y * scale);
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
			canvas.style.width = `${size.x}px`;
			canvas.style.height = `${size.y}px`;
		}
		canvas.hidden = false;
		L.DomUtil.setPosition(canvas, corner);
		ctx.clearRect(0, 0, width, height);

		const stamp = (handles: Handle[], grow: number, line: number, fill: string, stroke: string) => {
			const dot = this.dot(radius + grow, line, fill, stroke), half = dot.width / 2;
			for (const handle of handles) {
				if (handle.kind === 'side') {
					this.bar(ctx, handle, radius + grow, line, fill, stroke);
				} else { // on whole pixels, or it would get blurry
					ctx.drawImage(dot, Math.round(handle.x * scale) - half, Math.round(handle.y * scale) - half);
				}
			}
		};
		const same = (h: Handle, c: Corner | null) => h.part === c?.part && h.index === c.index;
		const {shown} = this.shown;
		const {guides = [], marks = []} = this.screen ?? {}, moved = (line: XY[]) => line.map(p => ({x: p.x - corner.x, y: p.y - corner.y}));
		for (const [width, color] of [[7, light], [3, accent]] as const) {
			for (const line of marks) { this.line(ctx, moved(line), width, color); }
		}
		for (const line of guides) { this.line(ctx, moved(line), 1, accent); }
		for (const {x, y, stem} of shown) { if (stem) { this.line(ctx, [stem, {x, y}], 1.5, accent); } }
		ctx.globalAlpha = 0.75;
		stamp(shown.filter(h => h.middle), -1.5, 1.5, light, accent);
		ctx.globalAlpha = 1;
		stamp(shown.filter(h => !h.middle), 0, 2, light, accent);
		stamp(shown.filter(h => h.middle === hovered?.middle && same(h, hovered)), 1.5, 2, light, accent);
		stamp(shown.filter(h => !h.middle && same(h, marked)), 1, 2, accent, light);
	}

	private line(ctx: CanvasRenderingContext2D, points: XY[], width: number, color: string): void {
		const scale = devicePixelRatio;
		ctx.beginPath();
		for (const {x, y} of points) { ctx.lineTo(x * scale, y * scale); }
		ctx.lineCap = ctx.lineJoin = 'round';
		ctx.lineWidth = width * scale;
		ctx.strokeStyle = color;
		ctx.stroke();
	}

	/** The handle of a side is a short bar that lies on it. */
	private bar(
		ctx: CanvasRenderingContext2D, {x, y, angle = 0}: Handle, radius: number, line: number, fill: string, stroke: string
	): void {
		const across = angle * RADIANS, dx = radius * Math.sin(across), dy = radius * Math.cos(across);
		const ends = [{x: x - dx, y: y + dy}, {x: x + dx, y: y - dy}];
		this.line(ctx, ends, 1.2 * radius + line, stroke);
		this.line(ctx, ends, 1.2 * radius - line, fill);
	}

	/** A picture of a round handle. Copying it many times is about ten times faster than painting that many circles. */
	private dot(radius: number, line: number, fill: string, stroke: string): HTMLCanvasElement {
		const scale = devicePixelRatio, look = [radius, line, fill, stroke, scale].join(' ');
		let dot = this.dots.get(look);
		if (!dot) {
			dot = document.createElement('canvas');
			const half = Math.ceil((radius + line / 2) * scale) + 1, ctx = dot.getContext('2d');
			dot.width = dot.height = 2 * half;
			if (ctx) {
				ctx.arc(half, half, radius * scale, 0, 2 * Math.PI);
				ctx.lineWidth = line * scale;
				ctx.fillStyle = fill;
				ctx.strokeStyle = stroke;
				ctx.fill();
				ctx.stroke();
			}
			this.dots.set(look, dot);
		}
		return dot;
	}
}
