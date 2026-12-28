import {textIn, type TextLabel} from '../shapes/index.ts';

/** What the map would react to. */
const EVENTS = ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick', 'contextmenu', 'keydown', 'keypress', 'keyup'];

/** Lets people type a text right where it is on the map. */
export class Typing {
	private readonly listeners = new AbortController();

	/**
	 * `change` is called with the text after every key. `end` is called when people are done, with Enter or by clicking
	 * somewhere else, or when they take it back with Escape.
	 */
	constructor(
		private readonly label: TextLabel, name: string, change: (text: string) => void, end: (isCanceled: boolean) => void
	) {
		const {words} = label, {signal} = this.listeners;
		try {
			words.contentEditable = 'plaintext-only';
		} catch { // a browser that doesn't know this
			words.contentEditable = 'true';
		}
		words.setAttribute('role', 'textbox');
		words.setAttribute('aria-label', name);
		for (const type of EVENTS) { words.addEventListener(type, e => { e.stopPropagation(); }, {signal}); }
		// when people select words and let go next to the text, it isn't a click on the map
		words.addEventListener('pointerdown', e => { if (e.isTrusted) { words.setPointerCapture(e.pointerId); } }, {signal});
		words.addEventListener('dragstart', e => { e.preventDefault(); }, {signal}); // what's selected isn't for dropping elsewhere
		words.addEventListener('input', () => { change(textIn(words)); }, {signal});
		words.addEventListener('keydown', e => {
			// while someone writes Japanese, for example, Enter only chooses a word; Safari says that with this old number
			if (e.isComposing || e.keyCode === 229) { return; }
			if (e.key === 'Escape' || e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				end(e.key === 'Escape');
			}
		}, {signal});
		words.addEventListener('blur', () => {
			// it's still the active element if people only went to another window
			if ((words.getRootNode() as Document).activeElement !== words) { end(false); }
		}, {signal});
		words.focus({preventScroll: true});
		getSelection()?.selectAllChildren(words);
	}

	/** Makes it a normal text again. Returns whether it had the focus, which something else should get now. */
	stop(): boolean {
		const {label: {form, words}, listeners} = this, hadFocus = words.matches(':focus'), selection = getSelection();
		listeners.abort();
		if (words.contains(selection?.anchorNode ?? null)) { selection?.removeAllRanges(); }
		words.contentEditable = 'false';
		words.removeAttribute('role');
		words.removeAttribute('aria-label');
		words.textContent = form.text; // without spaces around it, and without what was pasted along with it
		return hadFocus;
	}
}
