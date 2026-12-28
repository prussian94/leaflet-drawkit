import * as L from 'leaflet';
import type {FeatureGroup, LatLng, Layer, Map as LeafletMap, PathOptions} from 'leaflet';
import type {Form} from '../geo/points.ts';
import type {Change} from '../history.ts';
import {Draw, type DrawOptions, type Text, type ToolName, type ToolOptions, type UnitSystem} from '../index.ts';
import type {Command} from '../keys.ts';
import {Event, layerTypeOf, tell} from './events.ts';
import {textsFor} from './local.ts';

// These say what the public classes are for a drawing. They don't name these types with `implements`, because the types of the
// package leave out the members that are only for us.

/** What starts a tool: a button of the control, or the app with `new L.Draw.Polygon(map).enable()`. */
export interface Starter {
	readonly type: string;
	readonly tool: ToolName;
	/** The options for the new layer. */
	readonly style: object;
	readonly repeats: boolean;
	readonly units: UnitSystem;
}

/** What a control on the map lets people do. */
export interface Owner {
	/** The app's own group of shapes, if they can be changed. */
	readonly group: FeatureGroup | undefined;
	readonly canEdit: boolean;
	readonly canRemove: boolean;
	readonly selectedStyle: PathOptions | null;
	/** Whether edges can't cross any more when people edit shapes. */
	readonly isStrict: boolean;
	starterFor(tool: ToolName): Starter | undefined;
	remove(): unknown;
	addTo(map: LeafletMap): unknown;
}

/** A mode that the app has turned on, for editing or for deleting. It collects changes until the app saves them. */
export interface Session {
	readonly canEdit: boolean;
	/** Takes the changes that it's for, and returns the others. */
	take(step: Change[]): Change[];
	disable(): void;
}

/** The parts of a layer that leaflet-draw adds. */
export type EditedLayer = Layer & {edited?: boolean};

const drawings = new WeakMap<LeafletMap, Drawing>();

/** Tells the map about everything the way leaflet-draw does. There's one for each map. */
export class Drawing extends Draw {
	/** The controls that are on the map. */
	private readonly owners = new Set<Owner>();
	/** The layers that the app has made editable, with `layer.editing.enable()`. */
	private readonly enabled = new Set<Layer>();
	private readonly ownTexts: Text;
	private readonly ownUnits: DrawOptions['units'];
	private mode: Session | null = null;
	/** Who started the tool, and what leaflet-draw calls the shape. */
	private starter: Starter | null = null;
	private layerType = '';
	/** What `repeat` was before a tool with its own setting. */
	private ownRepeat: Draw['repeat'] = false;
	/** Whether a shape is done, and the app doesn't know yet. */
	private isCompleting = false;
	private isEscaping = false;
	private isDestroyed = false;
	/** What a shape looked like when people started to change it. */
	private first: Form | null = null;
	private isEditing = false;

	constructor(map: LeafletMap, shapes: FeatureGroup, readonly given: DrawOptions) {
		super(map, {...given, editable: false, shapes});
		this.ownTexts = {...this.text};
		this.ownUnits = given.units;
		this.updateTexts(null);
		drawings.set(map, this);

		this.on('tool', ({tool}) => {
			const {starter} = this;
			if (!tool && starter) { this.repeat = this.ownRepeat; }
			if (tool) {
				this.layerType = starter?.type ?? layerTypeOf(tool);
				if (starter) { tell(starter, 'enabled', {handler: starter.type}); }
				tell(map, Event.DRAWSTART, {layerType: this.layerType});
			} else if (!this.isCompleting) { // otherwise, the app has to get the shape first
				if (this.isEscaping) { tell(map, 'draw:canceled', {layerType: this.layerType}); }
				this.tellStop(this.layerType, starter);
			}
		});
		this.on('point', ({points, shape}) => {
			if (shape === 'line' || shape === 'polygon') { tell(map, Event.DRAWVERTEX, {layers: markersAt(points)}); }
		});
		this.on('select', ({layers: [layer]}) => {
			if (this.isEditing) {
				this.isEditing = false;
				tell(map, Event.EDITSTOP, {handler: 'edit'});
			}
			if (layer && [...this.owners].some(({isStrict}) => isStrict)) { Object.assign(layer.options, {allowSelfIntersection: false}); }
		});
	}

	override destroy(): void {
		if (this.isDestroyed) { return; }
		this.isDestroyed = true;
		if (drawings.get(this.map) === this) { drawings.delete(this.map); }
		super.destroy();
	}

	// Who uses it

	get hasGroup(): boolean { return [...this.owners].some(({group}) => group); }

	/** The controls that would fit another group too. */
	get others(): Owner[] { return [...this.owners].filter(({group}) => !group); }

	attach(owner: Owner): void {
		this.owners.add(owner);
		this.updateRights();
		this.updateTexts(null);
	}

	/** Apps often replace a control with another one, so this waits a moment before everything goes away. */
	detach(owner: Owner): void {
		this.owners.delete(owner);
		if (!this.owners.size) {
			this.stop();
			setTimeout(() => {
				if (!this.owners.size && !this.enabled.size && !this.mode && !this.tool) { this.destroy(); }
			});
		}
		this.updateRights();
	}

	get session(): Session | null { return this.mode; }

	set session(session: Session | null) {
		this.mode = session;
		this.updateRights();
	}

	/** Makes a single layer editable, also without a control. */
	enable(layer: Layer): void {
		this.enabled.add(layer);
		if (!this.shapes.hasLayer(layer)) {
			if (this.hasGroup) { console.warn('leaflet-drawkit can only edit layers that are in `edit.featureGroup`.'); } else { this.shapes.addLayer(layer); }
		}
		this.updateRights();
		this.select(layer);
	}

	disable(layer: Layer): void {
		this.enabled.delete(layer);
		if (this.selected.includes(layer)) { this.select(null); }
		if (!this.hasGroup) { this.shapes.removeLayer(layer); } // this group isn't on the map, so the layer stays there
		this.updateRights();
	}

	isEnabled(layer: Layer): boolean { return this.enabled.has(layer); }

	private updateRights(): void {
		if (this.isDestroyed) { return; }
		const owners = [...this.owners], editable = this.mode?.canEdit ?? (this.enabled.size > 0 || owners.some(({canEdit}) => canEdit));
		this.selectedStyle = owners.find(({selectedStyle}) => selectedStyle)?.selectedStyle ?? null;
		if (editable !== this.editable) { this.editable = editable; }
	}

	private updateTexts(type: string | null): void { Object.assign(this.text, this.ownTexts, textsFor(type)); }

	// Drawing

	override start<K extends ToolName>(tool: K, options?: ToolOptions[K]): this {
		const starter = [...this.owners].map(owner => owner.starterFor(tool)).find(Boolean);
		return starter && !options ? this.startFor(starter) : this.switchTo(null, () => super.start(tool, options));
	}

	startFor(starter: Starter): this {
		return this.switchTo(starter, () => {
			const {repeats, style, tool, type, units} = starter;
			this.ownRepeat = this.repeat;
			this.repeat = repeats || this.repeat;
			this.units = this.ownUnits ?? units;
			this.updateTexts(type);
			super.start(tool, style);
		});
	}

	/** Whether this one has started the tool that's active. */
	isUsedBy(starter: Starter): boolean { return !!this.tool && this.starter === starter; }

	/** The shape before this one is done first, and it still belongs to who started it. */
	private switchTo(starter: Starter | null, start: () => void): this {
		this.leave();
		this.starter = starter;
		start();
		return this;
	}

	private tellStop(layerType: string, starter: Starter | null): void {
		tell(this.map, Event.DRAWSTOP, {layerType});
		if (starter) { tell(starter, 'disabled', {handler: starter.type}); }
	}

	override complete(form: Form): void {
		this.isCompleting = true;
		super.complete(form);
		this.isCompleting = false;
	}

	/** The app adds a new shape to its group itself, or drops it. */
	protected override addNew(layer: Layer): void {
		const {layerType, map, shapes, starter, tool} = this;
		this.isCompleting = false;
		tell(map, Event.CREATED, {layer, layerType});
		this.tellStop(layerType, starter);
		if (tool && this.tool === tool) { tell(map, Event.DRAWSTART, {layerType}); } // it goes on with the next one

		if (this.isDestroyed || !shapes.hasLayer(layer)) { return; }
		const step = [{layer, before: null, after: this.formOf(layer)}];
		this.history.add(step);
		super.apply(step);
		this.selectNew(layer);
	}

	/** Apps look at this to tell new shapes from saved ones, so it stays the way they have set it. */
	protected override identify(): void {}

	protected override run(command: Command, e: KeyboardEvent): boolean {
		this.isEscaping = command === 'escape';
		const isDone = super.run(command, e);
		this.isEscaping = false;
		return isDone;
	}

	// Editing

	override remove(layer: Layer | null = null): this {
		const isAllowed = !!layer || !!this.tool || this.canRemoveCorner || [...this.owners].some(({canRemove}) => canRemove);
		return isAllowed ? super.remove(layer) : this;
	}

	override begin(layer: Layer): void {
		this.first = this.formOf(layer);
		if (!this.isEditing && !this.mode) {
			this.isEditing = true;
			tell(this.map, Event.EDITSTART, {handler: 'edit'});
		}
		tell(layer, 'editstart');
	}

	override notify(event: 'create' | 'update' | 'remove' | 'change', layer: Layer): void {
		super.notify(event, layer);
		if (event !== 'change') { return; }
		tell(layer, 'editdrag');
		this.tellEdit(layer, this.first, false);
	}

	protected override apply(step: Change[]): void {
		super.apply(step);
		for (const {layer, before, after} of step) {
			if (before && after) {
				(layer as EditedLayer).edited = true;
				tell(layer, 'edit');
				this.tellEdit(layer, before, true);
			} else if (!after) {
				tell(layer, 'deleted');
			}
		}
		const {map} = this, rest = this.mode?.take(step) ?? step;
		const [edited, removed] = [true, false].map(isThere => rest.filter(({before, after}) => before && !!after === isThere));
		if (edited.length) {
			for (const {layer} of edited) { (layer as EditedLayer).edited = false; } // it's saved now
			tell(map, Event.EDITED, {layers: groupOf(edited)});
		}
		if (removed.length) { tell(map, Event.DELETED, {layers: groupOf(removed)}); }
		for (const {layer, before} of rest) {
			if (!before) { tell(map, Event.CREATED, {layer, layerType: layerTypeOf(this.typeOf(layer) ?? '')}); }
		}
	}

	/** Says what kind of change it was. For lines, polygons and markers, leaflet-draw does that at the end of a drag. */
	private tellEdit(layer: Layer, before: Form | null, isDone: boolean): void {
		const {map} = this, now = this.formOf(layer), type = this.typeOf(layer);
		if (type === 'circle' || type === 'rectangle' || type === 'circleMarker' || type === 'marker' && isDone) {
			const isMoved = !before || !now || sizeOf(before, map) === sizeOf(now, map);
			tell(map, isMoved ? Event.EDITMOVE : Event.EDITRESIZE, {layer});
		} else if (isDone && now) {
			tell(map, Event.EDITVERTEX, {layers: markersAt(pointsOf(now)), poly: layer});
		}
	}
}

/** The drawing on a map, if there's one already. */
export const findDrawing = (map: LeafletMap): Drawing | undefined => drawings.get(map);

/** The drawing on a map. The first control or tool that needs one makes it. */
export function drawingOn(map: LeafletMap, group?: FeatureGroup, options?: DrawOptions): Drawing {
	const now = drawings.get(map), isRight = now && (!group || group === now.shapes) && (!options || options === now.given);
	if (now && isRight) { return now; }
	if (now?.hasGroup && group && group !== now.shapes) {
		throw new Error('A map can only have controls for one `edit.featureGroup` at a time.');
	}
	const others = now?.others ?? [];
	for (const owner of others) { owner.remove(); }
	now?.destroy();
	const next = new Drawing(map, group ?? now?.shapes ?? new L.FeatureGroup(), options ?? now?.given ?? {});
	for (const owner of others) { owner.addTo(map); }
	return next;
}

const pointsOf = ({points}: Form): LatLng[] => [points].flat(3) as LatLng[];

const groupOf = (step: Change[]) => new L.LayerGroup(step.map(({layer}) => layer));

/** leaflet-draw gives apps the markers that it uses as handles. */
const markersAt = (points: readonly LatLng[]) => new L.LayerGroup(points.map(point => new L.Marker(point)));

/** Something that stays the same when a shape is only moved. */
function sizeOf(form: Form, map: LeafletMap): string {
	if (typeof form.radius === 'number') { return `${form.radius}`; }
	const bounds = new L.LatLngBounds(pointsOf(form));
	const {x, y} = map.project(bounds.getNorthEast(), 0).subtract(map.project(bounds.getSouthWest(), 0));
	return `${x.toFixed(8)} ${y.toFixed(8)}`;
}
