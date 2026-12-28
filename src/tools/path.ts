import type {LatLng} from 'leaflet';
import type {Draw} from '../draw.ts';
import type {Handles} from '../edit/handles.ts';
import {inSteps, turned} from '../geo/angle.ts';
import {Ground} from '../geo/ground.ts';
import type {Form} from '../geo/points.ts';
import {pointsToKeep, weightsOf} from '../geo/stroke.ts';
import type {Pointer} from '../input.ts';
import {layerPoint} from '../leaflet.ts';
import {crossesAt, crossesFrom} from '../rules.ts';
import type {Reading} from '../ui/readout.ts';
import {Draft} from './draft.ts';
import {positionEntry, type Entry, type Plan, type Tool, type TypedValues} from './tool.ts';

/** How close to the first or last point a click has to be to finish there, in pixels. */
const REACH = {mouse: 10, touch: 20};
/** Without a mouse, what people haven't typed yet comes from a place this far away from the last point, in pixels. */
const ASIDE = 100;
/** While people draw by hand, there's a point every so many pixels. */
const STROKE_STEP = 2;
/** How far off such a line can be afterwards, with fewer points. If edges would cross then, it gets more of them. */
const STROKE_ERROR = [1.5, 0.5];

/** The points that people have placed. */
export interface Placed {
	points: LatLng[];
	/** How many of them came together: one with a click, and more with a line that's drawn by hand. */
	steps: number[];
}

/** A line that's being drawn by hand. */
interface Stroke {
	/** Where the pointer has been. */
	line: LatLng[];
	/** Where it is now, or what's there to snap to. */
	end: LatLng;
	/** Whether it starts at the last point. */
	isJoined: boolean;
	/** Whether edges cross, although that isn't allowed. */
	isWrong: boolean;
	touch: boolean;
}

/** Draws a shape point by point, or by hand. */
export class PathTool implements Tool {
	readonly exclusive = true;
	readonly isOpen = true;
	readonly placed: Placed;

	private undone: LatLng[][] = [];
	/** Where the current press started. */
	private from: Pointer | null = null;
	private stroke: Stroke | null = null;
	/** Where the next point would go. */
	private next: LatLng | null = null;
	/** The length and the direction of the next edge, or the place of the next point, if someone typed that. */
	private typed: TypedValues = {};
	/** Where the mouse is. */
	private pointer: Pointer | null = null;
	/** Whether the edge back to the first point is allowed. */
	private canClose = true;
	/** Whether there's a mouse, or a pen that's felt above the screen. A finger is gone between taps. */
	private hovers = false;
	private touch = false;
	private readonly maxPoints: number;
	private readonly draft: Draft;

	/**
	 * `sizes` are what the shape has until people set them. `placed` is there when people come back from that to placing
	 * the points.
	 */
	constructor(
		private readonly draw: Draw, private readonly handles: Handles, private readonly plan: Plan,
		private readonly sizes: object, placed: Placed = {points: [], steps: []}
	) {
		const {options, shape: {maxPoints = Infinity, minPoints}} = plan;
		this.maxPoints = Math.min(maxPoints, options.maxPoints ? Math.max(options.maxPoints, minPoints) : Infinity);
		this.placed = placed;
		if (this.points.length >= this.maxPoints) { this.takeBack(); } // it would be finished already
		this.draft = new Draft(draw, handles, plan);
		this.update();
	}

	private get points(): LatLng[] { return this.placed.points; }

	get takesStrokes(): boolean { return this.plan.shape.edges; }

	get hint(): string {
		const {canClose, canFinish, draw, plan, points, takesStrokes} = this;
		if (!points.length) { return plan.hint ?? (draw.freehand && takesStrokes ? 'strokeStart' : 'firstPoint'); }
		return !canClose ? 'crossing' : canFinish ? 'lastPoint' : 'nextPoint';
	}

	get form(): Form { return this.formOf(this.points); }
	get canFinish(): boolean { return this.points.length >= this.plan.shape.minPoints && this.canClose; }
	get canUndo(): boolean { return this.points.length > 0; }
	get canRedo(): boolean { return this.undone.length > 0; }
	get reading(): Reading | null { return this.hovers ? null : this.measure(this.points); }

	private formOf(points: LatLng[]): Form {
		const {draw, plan, sizes} = this;
		return plan.shape.start(points, {...sizes, ...plan.given}, draw.map);
	}

	undo(): void {
		if (!this.points.length) { return; }
		this.takeBack();
		this.update();
		this.follow(); // the next one could still be where someone has typed it
		this.changed();
	}

	private takeBack(): void {
		const {points, steps} = this.placed;
		this.undone.push(points.splice(-(steps.pop() ?? 1)));
	}

	redo(): void {
		const points = this.undone.pop();
		if (points) { this.add(points); }
	}

	destroy(): void { this.draft.destroy(); }

	tap(p: Pointer): boolean {
		this.touch = p.touch;
		const next = this.aim(p);
		if (p.touch) { this.draw.snapper.hide(); }
		if (this.endAt(p, next) === null) {
			this.place(next);
		} else if (this.canFinish) {
			this.draw.finish(); // this also covers a double click, and keeps it from adding the same point twice
		} else if (!this.canClose) {
			this.refuse(this.points[0]);
		}
		return true;
	}

	place(latlng: LatLng): void {
		if (this.crosses([...this.points, latlng])) {
			this.refuse(latlng);
			return;
		}
		this.undone = [];
		this.add([latlng]);
	}

	/** Adds points that belong together. `isLast` says that they complete the shape. */
	private add(more: readonly LatLng[], isLast = false): void {
		const {draw, placed: {points, steps}} = this;
		points.push(...more);
		steps.push(more.length);
		this.next = null;
		this.changed();
		// unless the app has stopped this already
		if ((isLast || points.length >= this.maxPoints) && draw.drawing === this) { draw.finish(); }
	}

	// Drawing by hand

	press(p: Pointer): boolean {
		this.from = p;
		return this.takesStrokes && this.draw.freehand;
	}

	drag(p: Pointer): void {
		const {draw, from, handles, points} = this, {map, snapper} = draw, last = points.at(-1);
		this.touch = p.touch;
		if (!this.stroke) {
			const start = from ?? p, isJoined = !!last && this.isNear(last, start);
			this.stroke = {
				line: [isJoined ? last : snapper.place(start, {isDirect: true})], end: p.latlng, isJoined, isWrong: false, touch: p.touch
			};
			this.typed = {};
			this.next = null;
			handles.mark(null);
		}
		const {stroke} = this, {line} = stroke;
		if (map.latLngToContainerPoint(line[line.length - 1]).distanceTo(p.point) >= STROKE_STEP) { line.push(p.latlng); }
		stroke.end = snapper.place(p, {isDirect: true});
		stroke.isWrong = this.plan.options.allowSelfIntersection === false && !this.pointsOf(stroke);
		this.redraw();
		draw.fire('measure', {measurements: this.hovers ? null : this.measure(this.shown)});
	}

	drop(): void {
		const {draw, points: {length}, stroke} = this, points = stroke && this.pointsOf(stroke);
		this.stroke = null;
		draw.snapper.hide();
		if (points?.length) {
			this.undone = [];
			this.add(points, !length); // a line that's the whole drawing completes it
		} else if (stroke) {
			this.cancel();
			if (!points) { draw.refuse(draw.text.crossing, stroke.end, stroke.touch); }
		}
	}

	cancel(): void {
		this.stroke = null;
		this.redraw();
		this.draw.snapper.hide();
		this.draw.fire('state');
	}

	/** The points that a line drawn by hand needs. Returns nothing if edges would cross, and that isn't allowed. */
	private pointsOf({end, isJoined, line, touch}: Stroke): LatLng[] | undefined {
		const {draw: {map}, maxPoints, plan: {options, shape}, points} = this, start = points[0] ?? line[0];
		const all = line.at(-1)?.equals(end, 0) ? [...line] : [...line, end];
		// back at the start, a polygon is complete
		while (shape.closed && all.length > 3 && this.isNear(start, {point: map.latLngToContainerPoint(all[all.length - 1]), touch})) { all.pop(); }

		const weights = weightsOf(all.map(p => layerPoint(map, p))), count = maxPoints - points.length + (isJoined ? 1 : 0);
		const lines = STROKE_ERROR.map(error => pointsToKeep(weights, error, count).filter(i => i || !isJoined).map(i => all[i]));
		return options.allowSelfIntersection === false ?
			lines.find(some => !crossesFrom([...points, ...some], points.length, map)) : lines[0];
	}

	get fields(): Entry[] {
		const {draw: {map}, plan: {shape}, points, typed} = this, last = points.at(-1);
		const next = this.next && !points.includes(this.next) ? this.next : undefined, position = positionEntry(typed.position, next);
		if (!last || !shape.edges) { return [position]; }
		return [
			{name: 'segment', unit: 'length' as const, value: next && map.distance(last, next)},
			{name: 'direction', unit: 'angle' as const, value: next && new Ground(map).heading(last, next)}
		].map((field): Entry => {
			const value = typed[field.name];
			return {...field, group: field.name, value: value ?? field.value, isTyped: value !== undefined};
		}).concat(position);
	}

	enter(name: string, value: number | LatLng | undefined): boolean {
		const {position, [name]: _, ...others} = this.typed, {typed} = this;
		// a place says everything, and otherwise the length and the direction do
		this.typed = value === undefined ? {...others, ...name !== 'position' && position && {position}} :
			name === 'position' ? {position: value} : {...others, [name]: name === 'direction' ? turned(value as number) : value};
		const isPossible = name !== 'segment' || value === undefined || value as number > 0 && !!this.ahead(this.pointer ?? this.aside);
		if (!isPossible) { this.typed = typed; }
		this.follow();
		return isPossible;
	}

	accept(): void {
		const {draw, next, points} = this;
		if (next && !points.includes(next)) { this.place(next); } else { draw.finish(); }
	}

	private get hasTyped(): boolean { return Object.keys(this.typed).length > 0; }

	/** A place for what people haven't typed yet, if there's no mouse: straight on, or to the right. */
	private get aside(): Pick<Pointer, 'free' | 'latlng' | 'lock' | 'touch'> {
		const {draw: {map}, points} = this, [last, before] = points.slice(-2).reverse().map(p => map.latLngToContainerPoint(p));
		const start = last ?? map.getSize().divideBy(2), length = before ? start.distanceTo(before) : 0;
		const way: [number, number] = length ? [(start.x - before.x) / length * ASIDE, (start.y - before.y) / length * ASIDE] : [ASIDE, 0];
		return {latlng: map.containerPointToLatLng(start.add(way)), free: true, lock: false, touch: false};
	}

	/** Where a click would place the next point. */
	private aim(p: Pick<Pointer, 'free' | 'latlng' | 'lock' | 'touch'>): LatLng {
		const {draw: {snapper}, hasTyped, plan: {shape}, points, typed: {position}} = this, [first, second] = points;
		if (!hasTyped && !(p.lock && first && shape.edges)) {
			const [last, before] = points.slice(-2).reverse(), lines = before ? [{through: last, a: before, b: last}] : [];
			// a polygon also gets a right angle at its first point, and a side that's parallel to its first one
			const closing = second && shape.closed ? [first, last].map(through => ({through, a: first, b: second})) : [];
			return snapper.place(p, {own: points, lines: shape.edges ? [...lines, ...closing] : []});
		}
		snapper.hide();
		return position as LatLng | undefined ?? this.ahead(p) ?? p.latlng;
	}

	/** Where the next point goes with the length and the direction that someone typed. Shift gives a round direction. */
	private ahead({latlng, lock}: Pick<Pointer, 'latlng' | 'lock'>): LatLng | undefined {
		const {draw: {map}, points, typed: {direction, segment}} = this, last = points[points.length - 1], ground = new Ground(map);
		return ground.along(last, direction as number | undefined ?? inSteps(ground.heading(last, latlng), lock), segment ?? latlng);
	}

	hover(p: Pointer | null): void {
		if (p) {
			this.touch = p.touch;
			if (!this.hovers) {
				this.hovers = true;
				this.draw.fire('state'); // the label has the numbers now, and not the bar
			}
		} else if (!this.hovers) { // a finger was lifted, which changes nothing
			return;
		}
		if (p || !this.hasTyped) { this.pointer = p; } // on the way to the bar, what was typed stays
		this.follow();
		if (!p) { this.draw.snapper.hide(); }
	}

	/** Shows where the next point would go. */
	private follow(): void {
		const {draw, handles, hasTyped, pointer, points} = this, next = pointer || hasTyped ? this.aim(pointer ?? this.aside) : null;
		const end = pointer && next && this.canFinish ? this.endAt(pointer, next) : null;
		this.next = end === null ? next : points[end];
		if (end !== null) { draw.snapper.hide(); }
		draw.setCursor(end === null ? 'crosshair' : 'pointer');
		handles.mark(end === null ? null : {part: 0, index: end});
		this.redraw();
		draw.fire('measure', {measurements: this.hovers || !next ? null : this.measure([...points, next])});
	}

	private isNear(place: LatLng, {point, touch}: Pick<Pointer, 'point' | 'touch'>): boolean {
		return this.draw.map.latLngToContainerPoint(place).distanceTo(point) < (touch ? REACH.touch : REACH.mouse);
	}

	/** The point that a click here would finish the shape on: the last one, or the first one of a closed shape. */
	private endAt(p: Pointer, next: LatLng): number | null {
		const {hasTyped, points} = this;
		if (hasTyped) { return null; }
		// it can also be further away, if the point is where others snap to
		const isNear = (i: number) => points[i] && (this.isNear(points[i], p) || points[i].equals(next, 0));
		if (isNear(points.length - 1)) { return points.length - 1; }
		return this.plan.shape.closed && isNear(0) ? 0 : null;
	}

	/** Whether the last one of these points makes edges cross, although that isn't allowed. */
	private crosses(points: LatLng[], isClosing = points.length >= this.maxPoints): boolean {
		const {draw, plan: {options, shape}} = this;
		return options.allowSelfIntersection === false && points.length > 2 &&
			crossesAt([points], {part: 0, index: points.length - 1}, shape.closed && isClosing, draw.map);
	}

	/** Says why a point can't go there. A mouse has seen it already. */
	private refuse(latlng: LatLng): void {
		if (!this.hovers) { this.draw.refuse(this.draw.text.crossing, latlng, this.touch); }
	}

	private changed(): void {
		const {draw, plan, points} = this;
		this.update();
		draw.fire('state');
		draw.fire('point', {shape: plan.name, points: [...points]});
	}

	/** Shows the points after there's another one, or one less. */
	private update(): void {
		this.typed = {};
		this.canClose = !this.crosses(this.points, true);
		this.redraw();
		this.draft.points(this.points);
	}

	/** The points, with where the next one would go or the line that's being drawn. */
	private get shown(): LatLng[] {
		const {next, points, stroke} = this;
		if (stroke) { return [...points, ...stroke.line.slice(stroke.isJoined ? 1 : 0), stroke.end]; }
		// over the last point, there's no next one, because a click there finishes the shape
		return next && next !== points[points.length - 1] ? [...points, next] : points;
	}

	private redraw(): void {
		const {draft, draw, next, points, shown: all, stroke} = this;
		const isNew = !!next && !points.includes(next), isWrong = stroke ? stroke.isWrong : isNew && this.crosses(all);
		draft.show(this.formOf(points.length || stroke ? all : []));
		draft.next(isNew ? next : null, isWrong); // on the first or last point, its handle lights up instead

		// without a mouse, the bar has the numbers, if there is a bar: only that listens to this event
		const reading = this.hovers || !draw.listens('measure') ? this.measure(all) : null;
		draw.label.show(reading && isWrong ? {problem: draw.text.crossing} : reading, all[all.length - 1], this.touch);
	}

	/** What to show about the last one of these points. */
	private measure(points: LatLng[]): Reading | null {
		const {draw: {map}, plan: {shape, steps}, stroke} = this;
		const position = points[points.length - 1], before = shape.edges && !stroke && points[points.length - 2];
		if (!position) { return null; }
		// with a single edge, the length of the whole shape would say the same again
		const {length, ...others} = points.length > 2 ? shape.measure(this.formOf(points), map) : {};
		// the other numbers depend on sizes that people haven't set yet
		return {
			...steps.length ? {} : others, length, position,
			...before && {segment: [map.distance(before, position)], direction: [new Ground(map).heading(before, position)]}
		};
	}
}
