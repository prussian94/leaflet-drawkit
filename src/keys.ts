/** What a key asks for. */
export type Command = 'undo' | 'redo' | 'finish' | 'escape' | 'back' | 'remove' | 'digit' | 'move' | 'place';

const COMMANDS: {[key: string]: Command | undefined} = {
	Enter: 'finish', Escape: 'escape', Backspace: 'back', Delete: 'remove', ' ': 'place'
};

/** Where the arrow keys go: to the right, and down. */
export const ARROWS: {[key: string]: [number, number] | undefined} = {
	ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]
};

function commandOf(e: KeyboardEvent): Command | undefined {
	if (e.altKey) { return undefined; }
	if (!e.ctrlKey && !e.metaKey) { return ARROWS[e.key] ? 'move' : /^[\p{Nd}.]$/u.test(e.key) ? 'digit' : COMMANDS[e.key]; }

	// where a keyboard has no Latin letters, go by the place of the key
	const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.replace('Key', '').toLowerCase();
	if (letter === 'z') { return e.shiftKey ? 'redo' : 'undo'; }
	return letter === 'y' && e.ctrlKey ? 'redo' : undefined;
}

/** The drawing that was used last. With several maps on a page, it's the one that gets keys pressed outside a map. */
let current: Keys | null = null;

/** Listens for keys on the map, and on the rest of the page where they can't be meant for something else. */
export class Keys {
	private readonly listeners = new AbortController();

	/** `run` gets the key too, and returns whether there was something to do. `isDrawing` tells whether a drawing tool is active. */
	constructor(
		private readonly container: HTMLElement,
		private readonly run: (command: Command, e: KeyboardEvent) => boolean,
		private readonly isDrawing: () => boolean
	) {
		const {signal} = this.listeners;
		container.addEventListener('keydown', e => { this.onKey(e, true); }, {signal});
		container.addEventListener('pointerdown', () => { this.use(); }, {signal, capture: true});
		container.addEventListener('focusin', () => { this.use(); }, {signal});
		document.addEventListener('keydown', e => { if (current === this) { this.onKey(e, false); } }, {signal});
	}

	/** Makes this the drawing that keys are for. */
	use(): void {
		current = this;
	}

	destroy(): void {
		this.listeners.abort();
		if (current === this) { current = null; }
	}

	private onKey(e: KeyboardEvent, onMap: boolean): void {
		const target = e.composedPath()[0];
		const command = commandOf(e);
		if (!command || e.defaultPrevented || !(target instanceof Element)) { return; }
		if (target.matches('input, textarea, select') || target instanceof HTMLElement && target.isContentEditable) { return; }

		const isButton = !!target.closest('button, a, [role=button]'), isUndo = command === 'undo' || command === 'redo';
		if (isButton && command === 'finish') { return; } // Enter presses the button

		// People often start drawing with a button that isn't on the map, or clear the drawing and want it back. That
		// button then still has the focus.
		if (!onMap && target !== document.body && !this.isDrawing() && !(isButton && isUndo)) { return; }

		if (command === 'digit' && !onMap && !this.isDrawing()) { return; } // it could be a shortcut of the app
		if ((command === 'move' || command === 'place') && target !== this.container) { return; } // they scroll the page, for example

		// Holding a key down goes on undoing and moving, but it shouldn't go on deleting. And with nothing left to undo on
		// the map, the browser shouldn't take back what was typed somewhere else on the page.
		if (e.repeat && !isUndo && command !== 'move' || this.run(command, e) || onMap && isUndo) {
			e.preventDefault();
			e.stopPropagation(); // a dialog around the map would close on Escape, for example
		}
	}
}
