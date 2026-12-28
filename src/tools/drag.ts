import type {LatLng} from 'leaflet';
import type {Draw} from '../draw.ts';
import type {Handles} from '../edit/handles.ts';
import {partsOf, type Form} from '../geo/points.ts';
import type {Pointer} from '../input.ts';
import {hasValue, type Step, type Values} from '../shapes/index.ts';
import {readingAt, type Reading} from '../ui/readout.ts';
import {Draft} from './draft.ts';
import {positionEntry, type Entry, type Plan, type Tool, type TypedValues} from './tool.ts';

/** A press that ends closer than this to where the last step ended was a click, and not a drag. In pixels. */
const MIN_DRAG = 6;
/** The second click of a double click comes within so many milliseconds, and a finger can be further away then. */
const DOUBLE = {time: 500, touch: 20};
/** Without a mouse, what people haven't typed yet comes from a place this far to the right of the last point, and below it. */
const ASIDE = 70;

type Aim = Pick<Pointer, 'free' | 'latlng' | 'lock' | 'touch'>;

/**
 * Sets the sizes of a shape one after the other, by dragging or with clicks: the radius of a circle, for example. That's
 * the same as moving a handle of a shape that has no size yet. The first press places the center, unless the shape
 * already has its points.
 */
export class DragTool implements Tool {
	readonly exclusive = true;
	/** Whether the shape had its points from the start. Then it also has sizes already, which people can take as they are. */
	readonly isOpen: boolean;

	/** The shape with its points, and then after each step. */
	private readonly forms: Form[] = [];
	/** Those that were taken back. */
	private undone: Form[] = [];
	/** The shape with the size that the pointer gives it now, and where that is. */
	private shown: {form: Form; at: LatLng} | null = null;
	/** Sizes that someone typed, or the place of the first point. */
	private typed: TypedValues = {};
	/** Where the mouse would place the first point. */
	private first: LatLng | null = null;
	/** Where the mouse is. */
	private pointer: Pointer | null = null;
	/** Where the pointer was when the last step ended, and when that was. */
	private last: {at: LatLng; time: number} | null = null;
	/** Whether the current press placed the center. */
	private isFirst = false;
	private hovers = false;
	private readonly draft: Draft;

	/** `form` is a shape with its points. */
	constructor(private readonly draw: Draw, handles: Handles, private readonly plan: Plan, form?: Form) {
		this.draft = new Draft(draw, handles, plan);
		this.isOpen = !!form;
		if (form) {
			this.forms.push(form);
			this.begin(this.points.at(-1));
		}
	}

	private get step(): Step | undefined { return this.plan.steps[this.forms.length - 1]; }

	/** The points that people placed. All corners of a rectangle are at the first one before it has a size. */
	private get points(): LatLng[] {
		const [form] = this.forms;
		return form ? partsOf(form.points)[0].slice(0, this.isOpen ? undefined : 1) : [];
	}

	get hint(): string { return this.step?.hint ?? this.plan.shape.hint ?? 'place'; }
	get form(): Form { return this.shown?.form ?? this.forms.at(-1) ?? {points: []}; }
	get canFinish(): boolean { return this.isOpen; }
	get canUndo(): boolean { return this.forms.length > 0; }
	get canRedo(): boolean { return this.undone.length > 0; }
	get reading(): Reading | null { return this.hovers ? null : this.measure(); }

	undo(): void {
		const {draw, forms, isOpen, points, undone} = this;
		if (isOpen && forms.length === 1) {
			draw.reopen(points);
			return;
		}
		const form = forms.pop();
		if (form) {
			undone.push(form);
			this.changed(null, !forms.length);
		}
	}

	redo(): void {
		const form = this.undone.pop();
		if (form) {
			this.forms.push(form);
			this.changed(null, this.forms.length === 1);
		}
	}

	destroy(): void {
		this.shown = null;
		this.draft.destroy();
	}

	get fields(): Entry[] {
		const {draw: {map}, first, form, forms, isOpen, plan: {given, shape}, shown, step, typed} = this;
		if (!forms.length) { return [positionEntry(typed.position, first)]; }
		const fields = (shape.fields?.(form, map) ?? []).filter(({name}) => step?.fields.includes(name) && !(name in given));
		return fields.map(field => {
			const {[field.name]: value = shown || isOpen ? field.value : undefined} = typed;
			return {...field, value, isTyped: field.name in typed};
		});
	}

	enter(name: string, value: number | LatLng | undefined): boolean {
		const {draw: {map}, plan: {given, shape}, typed} = this, {[name]: _, ...others} = typed;
		this.typed = value === undefined ? others : {...others, [name]: value};
		if (!this.forms.length) {
			this.next();
			return true;
		}
		this.again();
		if (value === undefined) { return true; }

		// if the shape can't have that size, it doesn't have it now
		const fields = shape.fields?.(this.form, map) ?? [], isPossible = hasValue(fields, name, value) &&
			fields.every(field => !(field.name in given) || hasValue(fields, field.name, (given as Values)[field.name]));
		// a new angle also changes where an arc ends, for example, and then that isn't what was typed any more
		this.typed = isPossible ?
			Object.fromEntries(Object.entries(this.typed).filter(([name, value]) => hasValue(fields, name, value))) : others;
		if (!isPossible) { this.again(); }
		return isPossible;
	}

	accept(): void {
		const {draw, first, forms, shown, typed: {position}} = this;
		if (forms.length) {
			if (shown) { this.complete(); } else { draw.finish(); }
		} else if (position ?? first) {
			this.place((position ?? first) as LatLng);
		}
	}

	private get hasTyped(): boolean { return Object.keys(this.typed).length > 0; }

	/** Where a press places the first point, or the end of the current step. What was typed is more important than what's near. */
	private aim(p: Aim): LatLng {
		const {draw: {snapper}, forms, hasTyped, step, typed: {position}} = this;
		if (hasTyped) {
			snapper.hide();
			return position as LatLng | undefined ?? p.latlng;
		}
		return snapper.place(p, {isDirect: forms.length > 0 && step?.kind !== 'corner'});
	}

	press(p: Pointer): boolean {
		this.isFirst = !this.forms.length;
		if (this.isFirst) {
			this.place(this.aim(p));
			this.last = {at: p.latlng, time: performance.now()}; // that can be next to where the point is now
			if (p.touch) { this.draw.snapper.hide(); }
		}
		return true;
	}

	drag(p: Pointer): void { this.follow(p); }
	drop(): void { this.complete(); }

	cancel(): void {
		if (this.isFirst) { this.undo(); } else { this.release(); }
	}

	tap(p: Pointer): boolean {
		if (this.isFirst) { return true; }
		const {canFinish, draw, last} = this;
		this.follow(p);
		if (this.shown) {
			this.complete();
		} else if (canFinish && !(last && performance.now() - last.time < DOUBLE.time)) {
			draw.finish(); // the click says that the shape is fine as it is
		}
		return true;
	}

	hover(p: Pointer | null): void {
		if (p && !this.hovers) {
			this.hovers = true;
			this.draw.fire('state'); // the label has the numbers now, and not the bar
		}
		if (p || !this.hasTyped) { this.pointer = p; } // on the way to the bar, what was typed stays
		if (!this.forms.length) {
			this.first = p && this.aim(p);
			this.next(p?.touch);
		} else if (p) {
			this.follow(p);
		} else if (!this.hasTyped) {
			this.release();
		}
		if (!p) { this.draw.snapper.hide(); }
	}

	/** Shows the shape again after people have typed something, or have deleted it. */
	private again(): void {
		const {hasTyped, pointer} = this;
		if (pointer) { this.follow(pointer); } else if (hasTyped) { this.pull(null); } else { this.release(); }
	}

	/** Shows where the first point would go. */
	private next(touch = false): void {
		const {draft, draw, first, typed: {position}} = this, at = (position ?? first) as LatLng | null;
		draft.next(at);
		draw.label.show(at && {position: at}, at, touch);
		draw.fire('measure', {measurements: null});
	}

	place(latlng: LatLng): void {
		const {draw, forms, plan: {given, shape}} = this;
		if (forms.length) {
			this.pull({latlng, free: true, lock: false, touch: false});
			this.complete();
		} else {
			this.undone = [];
			forms.push(shape.start([latlng], given, draw.map));
			this.changed(latlng, true);
		}
	}

	/** Shows the shape with the size that the pointer gives it. Where the last step ended, it stays as it was. */
	private follow(p: Pointer): void {
		const {draw, hasTyped, last} = this, isDouble = p.touch && last && performance.now() - last.time < DOUBLE.time;
		const reach = isDouble ? DOUBLE.touch : MIN_DRAG;
		if (last && !hasTyped && draw.map.latLngToContainerPoint(last.at).distanceTo(p.point) < reach) {
			this.release();
			draw.label.show(this.measure(), p.latlng, p.touch);
		} else {
			this.pull(p);
		}
	}

	/** Without a pointer, it's a place next to the last point. */
	private pull(pointer: Aim | null): void {
		const {draw, forms, plan: {given, shape}, step, typed} = this, before = forms.at(-1);
		if (!before || !step) { return; }
		const {lock, touch} = pointer ?? {lock: false, touch: false}, latlng = pointer ? this.aim(pointer) : this.aside;
		const form = step.pull(before, latlng, draw.map, lock, this.form, {...given, ...typed as Values});
		this.shown = {form, at: pointer?.latlng ?? latlng};
		this.draft.show(form);

		const size = shape.measure(form, draw.map);
		draw.label.show(pointer && readingAt(step.kind, size, step.kind === 'corner' ? this.cornerOf(form) : latlng), latlng, touch);
		draw.fire('measure', {measurements: pointer && !touch ? null : size}); // for a finger, the bar has the numbers too
	}

	/** The corner opposite the first one. Someone may have typed a size, and then it isn't where the pointer is. */
	private cornerOf({points}: Form): LatLng {
		const {draw: {map}, points: [first]} = this;
		return partsOf(points)[0].reduce((a, b) => map.distance(first, b) > map.distance(first, a) ? b : a);
	}

	private get aside(): LatLng {
		const {draw: {map}, points} = this;
		return map.containerPointToLatLng(map.latLngToContainerPoint(points[points.length - 1]).add([ASIDE, ASIDE]));
	}

	/** What to show while the pointer doesn't change anything. */
	private measure(): Reading | null {
		const {draw, form, forms, isOpen, plan, points} = this;
		if (!points.length) { return null; }
		return isOpen || forms.length > 1 ? plan.shape.measure(form, draw.map) : {position: points[0]};
	}

	/** Shows the shape as it was before the current step. If that's only a point, its handle is enough. */
	private release(): void {
		const {draft, draw, forms, isOpen} = this;
		this.shown = null;
		draft.show(isOpen || forms.length > 1 ? forms.at(-1) ?? null : null);
		draw.label.show(null);
		draw.snapper.hide();
	}

	/** Goes on with the next step, or adds the shape after the last one. If it was only a click, nothing changed. */
	private complete(): void {
		const {draw, forms, plan, shown} = this;
		if (shown && forms.length === plan.steps.length) {
			draw.complete(shown.form);
		} else if (shown) {
			this.undone = [];
			forms.push(shown.form);
			this.changed(shown.at, false);
		} else {
			draw.fire('state');
		}
	}

	private changed(at: LatLng | null, isPoint: boolean): void {
		const {draw, plan} = this;
		this.begin(at);
		draw.fire('state');
		if (isPoint) { draw.fire('point', {shape: plan.name, points: this.points}); }
	}

	/** Shows the shape before the current step. `at` is where the last one ended, if it was the pointer that did that. */
	private begin(at: LatLng | null = null): void {
		this.last = at && {at, time: performance.now()};
		this.typed = {};
		this.first = null;
		this.release();
		this.draft.next(null);
		this.draft.points(this.points);
	}
}
