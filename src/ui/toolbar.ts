import * as L from 'leaflet';
import type {ControlOptions, Map as LeafletMap} from 'leaflet';
import {canCombine} from '../combine.ts';
import type {Draw} from '../draw.ts';
import {shield} from '../leaflet.ts';
import {shapeNamed, shapeNames, type ShapeName} from '../shapes/index.ts';
import {Bar} from './bar.ts';
import {Button, type ButtonOptions} from './button.ts';

/** With more buttons than this, the drawing tools go in two columns. */
const COLUMN = 9;

/** The bar of each drawing, and how many toolbars it belongs to. */
const bars = new WeakMap<Draw, {bar: Bar; count: number}>();

/**
 * A button that isn't for drawing. `cut`, `split` and `merge` change shapes that are there, `remove` deletes the selected shape
 * or point, `clear` deletes everything, and `snap` turns snapping on and off.
 */
export type ToolbarAction = 'undo' | 'redo' | 'cut' | 'split' | 'merge' | 'remove' | 'clear' | 'snap';

const defaultActions: ToolbarAction[] = ['undo', 'redo', 'cut', 'split', 'merge', 'remove'];

export interface DrawToolbarOptions extends ControlOptions {
	/** The shapes to offer, in this order. The default is all of them. */
	tools?: readonly ShapeName[];
	/** The buttons below them, in this order. The default is `'undo'`, `'redo'`, `'cut'`, `'split'`, `'merge'` and `'remove'`. */
	actions?: readonly ToolbarAction[];
}

/**
 * Buttons for drawing and editing. A bar at the bottom of the map belongs to it: it shows what to do next while drawing,
 * and the size of the selected shape. A drawing can have several toolbars, which share this bar.
 */
export class DrawToolbar extends L.Control {
	/** @internal */
	protected draw: Draw;
	private readonly tools: readonly ShapeName[];
	private readonly actions: readonly ToolbarAction[];
	private buttons: Button[] = [];

	/** Tells the styles how much fits below each other. With many buttons or on a low map, they go in several columns. */
	private readonly resizes = new ResizeObserver(([map]) => {
		const bar = this.getContainer(), corner = bar?.parentElement, size = this.visible[0]?.offsetHeight;
		if (!bar || !corner || !size) { return; } // it's hidden
		const others = corner.offsetHeight - bar.offsetHeight; // Leaflet's zoom buttons, for example
		const room = Math.max(size, map.contentRect.height - others - 10);
		const count = this.tools.length + 1, most = Math.floor(room / size), rows = Math.min(most, Math.ceil(count / (count > COLUMN ? 2 : 1)));
		bar.style.maxHeight = `${room}px`;
		bar.style.setProperty('--ldk-rows', `${rows}`);
		// below two columns of tools, Undo and Redo go side by side
		bar.style.setProperty('--ldk-columns', `${Math.max(rows < count ? 2 : 1, Math.ceil(this.actions.length / most))}`);
	});

	constructor(draw: Draw, {tools = shapeNames, actions = defaultActions, ...options}: DrawToolbarOptions = {}) {
		super({position: 'topleft', ...options});
		this.draw = draw;
		this.tools = tools;
		this.actions = actions;
	}

	onAdd(map: LeafletMap): HTMLElement {
		const {draw} = this, {text} = draw;
		const leave = () => draw.leave();
		const drawing = [
			new Button({
				icon: 'select', label: () => text.select,
				pressed: () => !draw.tool, visible: () => draw.editable, run: leave
			}),
			...this.tools.map(shape => {
				const {icon = shape} = shapeNamed(shape), pressed = () => draw.tool === shape;
				return new Button({icon, label: () => this.labelFor(shape), pressed, run: () => pressed() ? leave() : draw.start(shape)});
			})
		];
		const editing = this.actions.map(name => new Button(this.optionsFor(name)));
		this.buttons = [...drawing, ...editing];

		const bar = document.createElement('div');
		bar.className = 'ldk-toolbar';
		bar.setAttribute('role', 'toolbar');
		bar.setAttribute('aria-label', text.toolbar);
		bar.setAttribute('aria-orientation', 'vertical');
		for (const group of [drawing, editing]) {
			const box = document.createElement('div');
			box.className = 'ldk-group';
			box.append(...group.map(button => button.element));
			bar.append(box);
		}
		for (const {element} of this.buttons) { element.tabIndex = -1; }
		this.update();
		bar.addEventListener('keydown', this.onKey);
		shield(bar);

		draw.on('state', this.update, this);
		draw.on('destroy', this.remove, this);
		this.resizes.observe(map.getContainer());
		const shared = bars.get(draw) ?? {bar: new Bar(draw), count: 0};
		shared.count++;
		bars.set(draw, shared);
		return bar;
	}

	/** The name of the button for a shape. @internal */
	protected labelFor(shape: ShapeName): string { return this.draw.say(shapeNamed(shape).label ?? shape); }

	/** What a button does that isn't for drawing. @internal */
	protected optionsFor(name: ToolbarAction): ButtonOptions {
		const {draw} = this, {text} = draw, isMac = /Mac|iP(hone|ad)/.test(navigator.platform);
		/** A tool for shapes that are there. It needs so many of them. */
		const combine = (tool: 'cut' | 'split' | 'merge', count: number): ButtonOptions => {
			const pressed = () => draw.tool === tool, hasEnough = () => {
				let missing = count;
				return draw.shapes.getLayers().some(layer => canCombine(layer) && !--missing);
			};
			return {
				icon: tool, label: () => text[tool], pressed, visible: () => draw.editable,
				enabled: () => pressed() || hasEnough(), run: () => pressed() ? draw.leave() : draw.start(tool)
			};
		};
		const actions: {[name in ToolbarAction]: ButtonOptions} = {
			cut: combine('cut', 1),
			split: combine('split', 1),
			merge: combine('merge', 2),
			undo: {
				icon: 'undo', label: () => text.undo, keys: isMac ? '⌘Z' : 'Ctrl+Z',
				enabled: () => draw.canUndo, run: () => draw.undo()
			},
			redo: {
				icon: 'redo', label: () => text.redo, keys: isMac ? '⇧⌘Z' : 'Ctrl+Y',
				enabled: () => draw.canRedo, run: () => draw.redo()
			},
			remove: {
				icon: 'remove', label: () => draw.canRemoveCorner ? text.removePoint : text.removeShape, keys: isMac ? '⌫' : 'Del',
				enabled: () => draw.selected.length > 0, visible: () => draw.editable, run: () => draw.remove()
			},
			clear: {
				icon: 'clear', label: () => text.clear,
				enabled: () => draw.shapes.getLayers().length > 0, run: () => draw.clear()
			},
			snap: {icon: 'snap', label: () => text.snap, pressed: () => draw.snap, run: () => { draw.snap = !draw.snap; }}
		};
		return actions[name];
	}

	onRemove(): void {
		this.draw.off('state', this.update, this);
		this.draw.off('destroy', this.remove, this);
		this.resizes.disconnect();
		this.buttons = [];
		const shared = bars.get(this.draw);
		if (shared && !--shared.count) {
			shared.bar.destroy();
			bars.delete(this.draw);
		}
	}

	private update(): void {
		for (const button of this.buttons) { button.update(); }
		const {visible} = this; // Tab stops at one of them
		if (visible.length && !visible.some(element => element.tabIndex === 0)) { visible[0].tabIndex = 0; }
	}

	private get visible(): HTMLElement[] {
		return this.buttons.map(button => button.element).filter(element => !element.hidden);
	}

	/** Tab goes to the toolbar as a whole, and the arrow keys move between its buttons. */
	private onKey = (e: KeyboardEvent): void => {
		const elements = this.visible, last = elements.length - 1;
		const now = elements.indexOf(e.target as HTMLElement);
		const to = {
			ArrowDown: now === last ? 0 : now + 1, ArrowRight: now === last ? 0 : now + 1,
			ArrowUp: now ? now - 1 : last, ArrowLeft: now ? now - 1 : last,
			Home: 0, End: last
		}[e.key];
		if (to === undefined || now < 0) { return; }
		elements[now].tabIndex = -1;
		elements[to].tabIndex = 0;
		elements[to].focus();
		e.preventDefault();
		e.stopPropagation(); // these keys would also move the map
	};
}
