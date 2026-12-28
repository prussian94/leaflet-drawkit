import type {LatLng} from 'leaflet';
import type {Draw} from '../draw.ts';
import type {Handles} from '../edit/handles.ts';
import {Typing} from '../edit/typing.ts';
import type {Form} from '../geo/points.ts';
import type {Pointer} from '../input.ts';
import type {TextLabel} from '../shapes/index.ts';
import {Draft} from './draft.ts';
import {positionEntry, type Entry, type Plan, type Tool} from './tool.ts';

/** Places a text, which people then type right there. */
export class TextTool implements Tool {
	readonly exclusive = true;
	readonly isOpen = true;
	readonly canRedo = false;
	readonly reading = null;

	private at: LatLng | null = null;
	/** Where the mouse would place it, or where someone typed that it goes. */
	private next: LatLng | null = null;
	private entered: LatLng | undefined;
	private typing: Typing | null = null;
	private typed = '';
	private readonly draft: Draft;

	constructor(private readonly draw: Draw, handles: Handles, private readonly plan: Plan) {
		this.draft = new Draft(draw, handles, plan);
		draw.setCursor('text');
	}

	get hint(): string { return this.at ? 'typeText' : 'place'; }
	get form(): Form {
		const {at, draw, plan: {given, shape}, typed} = this;
		return shape.start(at ? [at] : [], {...given, text: typed}, draw.map);
	}

	get canFinish(): boolean { return !!this.typed; }
	get canUndo(): boolean { return !!this.at; }

	undo(): void {
		this.clear();
		this.changed();
	}

	redo(): void {}

	destroy(): void {
		this.clear();
		this.draft.destroy();
	}

	private clear(): void {
		const hadFocus = this.typing?.stop();
		this.typing = this.at = this.next = null;
		this.entered = undefined;
		this.typed = '';
		this.draft.show(null);
		if (hadFocus) { this.draw.map.getContainer().focus({preventScroll: true}); }
	}

	place(latlng: LatLng): void {
		const {draft, draw} = this;
		this.clear();
		this.at = latlng;
		draft.show(this.form);
		draw.label.show(null);
		draw.snapper.hide();
		this.typing = new Typing(draft.layer as TextLabel, draw.text.text, text => {
			this.typed = text;
			draw.fire('state');
		}, isCanceled => {
			if (isCanceled) { draw.stop(); } else if (this.canFinish) { draw.finish(); }
		});
		this.changed();
	}

	private changed(): void {
		const {at, draw, plan} = this;
		draw.fire('state');
		draw.fire('point', {shape: plan.shape.type, points: at ? [at] : []});
	}

	get fields(): Entry[] { return this.at ? [] : [positionEntry(this.entered, this.next)]; }

	enter(_name: string, value: unknown): boolean {
		this.entered = value as LatLng | undefined;
		this.show();
		return true;
	}

	accept(): void {
		const next = this.entered ?? this.next;
		if (next) { this.place(next); }
	}

	tap(p: Pointer): boolean {
		this.place(this.entered ?? this.draw.snapper.place(p));
		return true;
	}

	hover(p: Pointer | null): void {
		if (this.at) { return; }
		this.next = p && this.draw.snapper.place(p);
		if (!p || this.entered) { this.draw.snapper.hide(); }
		this.show(p?.touch);
	}

	/** Shows where the text would go. */
	private show(touch = false): void {
		const {draft, draw} = this, next = this.entered ?? this.next;
		draft.next(this.entered ?? null); // the mouse shows it by itself
		draw.label.show(next && {position: next}, next, touch);
		draw.fire('measure', {measurements: null});
	}
}
