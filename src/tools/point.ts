import type {LatLng} from 'leaflet';
import type {Draw} from '../draw.ts';
import {PANE, type Handles} from '../edit/handles.ts';
import type {Form} from '../geo/points.ts';
import type {Pointer} from '../input.ts';
import {Draft} from './draft.ts';
import {positionEntry, type Entry, type Plan, type Tool} from './tool.ts';

/** Places a shape with one click: a marker, or a shape that has its sizes already. */
export class PointTool implements Tool {
	readonly exclusive = true;
	readonly isOpen = false;
	readonly hint = 'place';
	readonly form: Form = {points: []};
	readonly canFinish = false;
	readonly canUndo = false;
	readonly canRedo = false;
	readonly reading = null;

	/** Follows the mouse to show where the shape would go. */
	private readonly ghost: Draft;
	/** Where the mouse would place it. */
	private at: LatLng | null = null;
	/** Where someone typed that it goes. */
	private typed: LatLng | undefined;

	constructor(private readonly draw: Draw, handles: Handles, private readonly plan: Plan) {
		const options = {...plan.options, keyboard: false, opacity: 0.6, shadowPane: PANE};
		this.ghost = new Draft(draw, handles, {...plan, options});
	}

	private formAt(latlng: LatLng): Form {
		const {draw, plan: {given, shape}} = this;
		return shape.start([latlng], given, draw.map);
	}

	undo(): void {}
	redo(): void {}
	destroy(): void { this.ghost.destroy(); }

	place(latlng: LatLng): void { this.draw.complete(this.formAt(latlng)); }

	get fields(): Entry[] { return [positionEntry(this.typed, this.at)]; }

	enter(_name: string, value: unknown): boolean {
		this.typed = value as LatLng | undefined;
		this.show();
		return true;
	}

	accept(): void {
		const at = this.typed ?? this.at;
		if (at) { this.place(at); }
	}

	tap(p: Pointer): boolean {
		this.place(this.typed ?? this.draw.snapper.place(p));
		return true;
	}

	hover(p: Pointer | null): void {
		this.at = p && this.draw.snapper.place(p);
		if (!p || this.typed) { this.draw.snapper.hide(); }
		this.show(p?.touch);
	}

	private show(touch = false): void {
		const {draw, ghost} = this, at = this.typed ?? this.at;
		ghost.show(at && this.formAt(at));
		draw.label.show(at && {position: at}, at, touch);
		draw.fire('measure', {measurements: null});
	}
}
