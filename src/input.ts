import * as L from 'leaflet';
import type {LatLng, Map as LeafletMap, Point} from 'leaflet';
import {endPress, eventPoint, holdMap, setPanTolerance} from './leaflet.ts';

/** Where the pointer is. */
export interface Pointer {
	/** Pixels from the top left corner of the map. */
	point: Point;
	latlng: LatLng;
	/** A finger or a pen, which are less precise than a mouse. */
	touch: boolean;
	/** Whether the Shift key is down, for squares and round angles. */
	lock: boolean;
	/** Whether the Alt key is down, which turns snapping off. */
	free: boolean;
	/** The topmost element under it. */
	target: Element;
}

/** Whether people use this device with a finger. Then handles are larger. */
export const isCoarse = (): boolean => matchMedia('(pointer: coarse)').matches;

/** What the pointer does right now. Each drawing tool is a mode, and so is the editor. */
export interface Mode {
	/** Whether clicks are only for this mode. Otherwise they also reach the layers, and open popups for example. */
	readonly exclusive: boolean;
	/** A press started. Return `true` to use it, so that it doesn't pan the map. */
	press?(p: Pointer): boolean;
	/** A press that's in use moved. */
	drag?(p: Pointer): void;
	/** A drag ended. */
	drop?(): void;
	/** A press that's in use was interrupted. If it was a drag, it has to be taken back. */
	cancel?(): void;
	/** A press ended where it started. Return `false` to let the layers have the click as well. */
	tap?(p: Pointer): boolean;
	/** The mouse moved without a button down or ended a drag here. `null` if it left the map or a drag was taken back. */
	hover?(p: Pointer | null): void;
	/** Right click. Return `true` if it was used. */
	menu?(p: Pointer): boolean;
}

/** How far a press can move, in pixels, and still be a tap. */
const TOLERANCE = {mouse: 3, touch: 10, touchInUse: 6};
/** How close the cross for the arrow keys can come to the edges of the map before it moves. At the bottom, there's the bar. */
const PADDING = {paddingTopLeft: [50, 50], paddingBottomRight: [50, 90]} as const;

interface Press {
	id: number;
	touch: boolean;
	mode: Mode;
	start: Point;
	moved: boolean;
	/** Set if the mode uses this press: lets the map react to presses again. */
	release?: () => void;
}

/**
 * Turns the browser's pointer events into calls to the current mode.
 *
 * It listens in the capture phase, which comes before Leaflet's own listeners. So when a press starts on a handle, the
 * map can be stopped from panning before it has seen the press. This works the same on Leaflet 1.9 and 2.0, although
 * one listens to mouse and touch events and the other to pointer events.
 *
 * People without a mouse move a cross with the arrow keys. For the mode, that's the same as a mouse.
 */
export class Input {
	private press: Press | null = null;
	/** The last known position, for when the map moves under a pointer that doesn't. */
	private last: Pointer | null = null;
	/** Whether the click that follows the last press was used by a mode. */
	private clickUsed = false;
	private readonly container: HTMLElement;
	private readonly cross = document.createElement('div');
	private readonly listeners = new AbortController();

	/** `onCross` is called when the cross appears, and when the mouse has taken over again. */
	constructor(private readonly map: LeafletMap, private readonly mode: () => Mode, private readonly onCross: () => void) {
		const {cross} = this;
		this.container = map.getContainer();
		cross.className = 'ldk-cross';
		cross.hidden = true;
		this.container.append(cross);
		map.whenReady(() => this.listen()); // without a view, the pointer isn't anywhere on Earth yet
	}

	private listen(): void {
		const {container: c, map} = this;
		const options = {capture: true, signal: this.listeners.signal};
		c.addEventListener('pointerdown', this.onDown, options);
		c.addEventListener('pointermove', this.onMove, options);
		c.addEventListener('pointerleave', this.onLeave, {signal: options.signal});
		c.addEventListener('touchmove', this.onTouchMove, {...options, passive: false});
		c.addEventListener('mousedown', this.onMouseDown, options);
		c.addEventListener('click', this.onClick, options);
		c.addEventListener('dblclick', this.onClick, options);
		c.addEventListener('contextmenu', this.onMenu, options);
		// on the window, because a press that started on the map can go on and end anywhere
		window.addEventListener('pointermove', this.onMoveOutside, options);
		window.addEventListener('pointerup', this.onUp, options);
		window.addEventListener('pointercancel', this.onCancel, options);
		window.addEventListener('keydown', this.onModifier, options);
		window.addEventListener('keyup', this.onModifier, options);
		map.on('move', this.onMapMove, this);
	}

	destroy(): void {
		this.cancel();
		this.listeners.abort();
		this.map.off('move', this.onMapMove, this);
		this.cross.remove();
	}

	/** Takes back the drag that's going on. Returns `false` if there's none. */
	cancel(): boolean {
		const {press} = this;
		this.press = null;
		if (!press?.release) { return false; }
		press.release();
		this.clickUsed = true;
		press.mode.cancel?.();
		if (press.moved) { this.mode().hover?.(null); }
		return press.moved;
	}

	/**
	 * Whether an element is part of the map itself, and not a control, a popup or something else laid over it. A text that
	 * someone is typing isn't either, because a press there moves the cursor.
	 */
	isMap(target: EventTarget | null): target is Element {
		const {mapPane, popupPane} = this.map.getPanes();
		return target === this.container || target instanceof Element && mapPane.contains(target) &&
			!popupPane.contains(target) && !(target as HTMLElement).isContentEditable;
	}

	private onDown = (e: PointerEvent): void => {
		if (!e.isPrimary) { // a second finger, so this is a pinch and not a tap
			if (this.press?.mode.exclusive && this.press.release) {
				this.cancel(); // someone who draws with a finger can only move the map with two
			} else if (this.press && !this.press.release) {
				this.press.moved = true;
			}
			return;
		}
		this.cancel(); // in case the browser never told us that the last press ended
		this.hideCross();
		this.clickUsed = false;
		if (e.button !== 0 || !this.isMap(e.target)) { return; }

		this.takeFocus();
		const p = this.pointer(e), mode = this.mode();
		setPanTolerance(this.map, p.touch ? TOLERANCE.touch : TOLERANCE.mouse);
		const used = mode.press?.(p) ?? false;
		this.press = {
			id: e.pointerId, touch: p.touch, mode, start: p.point, moved: false,
			release: used ? holdMap(this.map) : undefined
		};
	};

	/** Browsers send this after `pointerdown` for a mouse, but only after `pointerup` for a finger. */
	private onMouseDown = (e: MouseEvent): void => {
		// it would select text, pick up a marker's image, or take the focus away from the handle that was just tapped, or the
		// selection from the text that this tap has opened for typing
		if (this.clickUsed || this.press?.release && this.isMap(e.target)) { e.preventDefault(); }
	};

	private onMove = (e: PointerEvent): void => {
		// the button was let go where the browser couldn't see it, over an embedded page for example
		const old = this.press;
		if (old?.id === e.pointerId && !e.buttons) {
			this.end(old);
			if (!old.moved && old.release) { old.mode.drop?.(); } // it doesn't hold anything any more
		}

		const {press} = this;
		if (!press) {
			if (e.pointerType !== 'touch' && !e.buttons) {
				// browsers also send this when something appears under a mouse that hasn't moved
				if (this.hasCross && !e.movementX && !e.movementY) { return; }
				this.hideCross();
				this.last = this.isMap(e.target) ? this.pointer(e) : null;
				this.mode().hover?.(this.last);
			}
			return;
		}
		if (e.pointerId !== press.id) { return; }

		const p = this.last = this.pointer(e);
		if (!press.moved) {
			const tolerance = !p.touch ? TOLERANCE.mouse : press.release ? TOLERANCE.touchInUse : TOLERANCE.touch;
			if (p.point.distanceTo(press.start) < tolerance) { return; }
			press.moved = true;
			// keep getting events when the pointer leaves the map; events made by a script have no pointer to capture
			if (press.release && e.isTrusted) { this.container.setPointerCapture(e.pointerId); }
		}
		if (press.release) { press.mode.drag?.(p); }
	};

	private onMoveOutside = (e: PointerEvent): void => {
		if (this.press && !e.composedPath().includes(this.container)) { this.onMove(e); }
	};

	/**
	 * Without this, Chrome also takes a drag for scrolling. If a second finger comes then, Leaflet 1.9 can only zoom with
	 * error messages.
	 */
	private onTouchMove = (e: TouchEvent): void => {
		if (this.press?.release && this.press.moved && e.cancelable) { e.preventDefault(); }
	};

	private onUp = (e: PointerEvent): void => {
		const {press} = this;
		if (e.pointerId !== press?.id) { return; }
		if (e.pointerType === 'touch') { this.last = null; }
		this.end(press);
		if (!press.moved && (press.release || press.mode.exclusive)) {
			if (!press.release) { endPress(this.map); }
			this.clickUsed = (press.mode.tap?.(this.pointer(e)) ?? false) || press.mode.exclusive;
		}
	};

	/** Ends a press. If it was a drag, that's done now. */
	private end(press: Press): void {
		const isDrag = press.moved && !!press.release;
		this.press = null;
		press.release?.();
		this.clickUsed = isDrag || press.mode.exclusive;
		if (isDrag) {
			press.mode.drop?.();
			this.mode().hover?.(this.last); // the mouse is still there, and what's under it can do something else now
		}
	}

	private onCancel = (e: PointerEvent): void => {
		if (e.pointerId === this.press?.id) { this.cancel(); }
	};

	private onLeave = (): void => {
		if (this.press || this.hasCross) { return; }
		this.last = null;
		this.mode().hover?.(null);
	};

	private onClick = (e: MouseEvent): void => {
		if (!this.isMap(e.target)) { return; }
		// `detail` is 0 for clicks made with the keyboard, which don't come from the last press
		if (this.mode().exclusive || this.clickUsed && e.detail > 0) { e.stopPropagation(); }
	};

	private onMenu = (e: MouseEvent): void => {
		if (!this.isMap(e.target)) { return; }
		const {press} = this;
		if (press?.release) {
			e.preventDefault();
			e.stopPropagation();
			if (press.touch) { return; } // a finger resting on a handle, not a request for a menu
			this.cancel();
			if (press.moved) { return; } // the right button takes back a drag
		} else if (press) {
			press.moved = true; // a long press isn't a tap
		}
		if (this.mode().menu?.(this.pointer(e))) {
			e.preventDefault();
			e.stopPropagation();
		} else if (this.mode().exclusive) {
			e.stopPropagation();
		}
	};

	/** The map moved, for example by scrolling to zoom. The pointer is now over another place, but the cross moves with the map. */
	private onMapMove(): void {
		const {cross, last, map} = this;
		if (!last) { return; }
		if (!this.hasCross) {
			this.repeat({...last, latlng: map.containerPointToLatLng(last.point)});
			return;
		}
		const at = map.latLngToContainerPoint(last.latlng), {x, y} = map.getSize();
		const point = new L.Point(Math.max(0, Math.min(at.x, x)), Math.max(0, Math.min(at.y, y)));
		cross.style.transform = `translate(${point.x}px, ${point.y}px)`;
		this.repeat({...last, point, latlng: point.equals(at) ? last.latlng : map.containerPointToLatLng(point)});
	}

	/** Whether people move the cross now, and not a mouse. */
	get hasCross(): boolean { return !this.cross.hidden; }

	/** Whether there's a mouse on the map, and people have used that last. */
	get hasMouse(): boolean { return !!this.last && !this.hasCross; }

	/** Shows the cross at a place. If that's outside of the map, the map moves. */
	aim(latlng: LatLng): void {
		const {container, cross, map} = this, isNew = cross.hidden;
		cross.hidden = false;
		this.last = {point: map.latLngToContainerPoint(latlng), latlng, touch: false, lock: false, free: false, target: container};
		map.panInside(latlng, {...PADDING, animate: false} as unknown as Parameters<LeafletMap['panInside']>[1]);
		this.onMapMove();
		if (isNew) { this.onCross(); }
	}

	/** Moves the cross by some pixels. Returns `false` if there's none. */
	step(x: number, y: number): boolean {
		const {last, map} = this;
		if (!last || !this.hasCross) { return false; }
		this.aim(map.containerPointToLatLng(last.point.add([x, y])));
		return true;
	}

	/** Does what a click at the cross would do. Returns `false` if there's none. */
	click(): boolean {
		const {last} = this, mode = this.mode();
		if (!last || !this.hasCross) { return false; }
		mode.press?.(last);
		mode.tap?.(last);
		this.again(); // for the next point
		return true;
	}

	hideCross(): void {
		if (!this.hasCross) { return; }
		this.cross.hidden = true;
		this.last = null;
		this.onCross();
	}

	/** Tells the mode where the mouse is, for one that has just started. */
	again(): void {
		if (this.last) { this.repeat(this.last); }
	}

	private onModifier = (e: KeyboardEvent): void => {
		const {last, press} = this, {altKey: free, key, shiftKey: lock} = e;
		if (!last || this.hasCross || key !== 'Shift' && key !== 'Alt') { return; }
		// otherwise the browser goes to its menu
		if (key === 'Alt' && (press?.release || this.mode().exclusive)) { e.preventDefault(); }
		if (last.lock !== lock || last.free !== free) { this.repeat({...last, free, lock}); }
	};

	/** The pointer didn't move, but something else about it changed. */
	private repeat(p: Pointer): void {
		const {press} = this;
		this.last = p;
		if (!press) {
			this.mode().hover?.(p);
		} else if (press.release && press.moved) {
			press.mode.drag?.(p);
		}
	}

	private pointer(e: MouseEvent): Pointer {
		const point = eventPoint(this.map, e);
		return {
			point,
			latlng: this.map.containerPointToLatLng(point),
			touch: 'pointerType' in e && e.pointerType !== 'mouse',
			lock: e.shiftKey,
			free: e.altKey,
			target: e.target as Element
		};
	}

	/**
	 * Gives the map the focus, so that it gets the keys. Leaflet 2 leaves the focus on a toolbar button, for example,
	 * and pressing Enter to finish a shape would then press that button again.
	 */
	takeFocus(focusVisible = false): void {
		const {activeElement} = this.container.getRootNode() as Document | ShadowRoot;
		if (!this.isMap(activeElement) || activeElement.matches('.ldk-picker')) {
			this.container.focus({preventScroll: true, focusVisible} as FocusOptions);
		}
	}

	/** Whether someone has just pressed a button with the keyboard. */
	get isKeyboard(): boolean {
		const {activeElement} = this.container.getRootNode() as Document | ShadowRoot;
		return !!activeElement?.matches(':is(button, a, [role=button]):focus-visible');
	}
}
