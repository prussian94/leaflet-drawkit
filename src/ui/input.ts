import type {Draw} from '../draw.ts';
import type {Entry} from '../tools/tool.ts';

/** What the map would react to. */
const EVENTS = ['keydown', 'keypress', 'keyup'];

/** A number in the bar that people can change. Without the focus, it looks like all the others. */
export class NumberInput {
	readonly element = document.createElement('input');
	/** Whether someone has typed something since it got the focus. */
	private isChanged = false;

	constructor(private readonly draw: Draw, private entry: Entry) {
		const {element} = this;
		element.className = 'ldk-input';
		element.type = 'text';
		element.inputMode = entry.unit === 'position' ? 'text' : 'decimal';
		element.enterKeyHint = 'done';
		element.autocomplete = 'off';
		element.spellcheck = false;
		element.placeholder = '–';
		element.setAttribute('aria-label', draw.say(entry.name));

		element.addEventListener('mousedown', this.onPress);
		element.addEventListener('focus', this.onFocus);
		element.addEventListener('input', this.onInput);
		element.addEventListener('blur', this.onBlur);
		element.addEventListener('keydown', this.onKey);
		for (const type of EVENTS) { element.addEventListener(type, e => { e.stopPropagation(); }); }
	}

	/** Shows another value, unless someone is typing one. */
	update(entry: Entry): void {
		this.entry = entry;
		this.element.classList.toggle('ldk-typed', entry.isTyped);
		if (!this.isChanged) { this.show(); }
	}

	/** Its value like the other measurements, also while someone is typing. */
	get words(): string { return this.draw.readout.shortly(this.entry); }

	/** Goes on with a number that someone started to type on the map. */
	type(digit: string): void {
		const {element} = this;
		element.focus({preventScroll: true});
		element.value = digit;
		this.onInput();
	}

	private show(): void {
		const {draw: {readout}, element, entry} = this, hasFocus = element.matches(':focus');
		const text = hasFocus ? readout.exactly(entry) : readout.shortly(entry);
		if (text !== element.value) { this.write(text); }
		if (hasFocus) { element.select(); } // typing replaces it, and a number without a unit is in the one that it had
	}

	private write(text: string): void {
		this.element.value = text;
		this.fit();
	}

	/** Makes it as wide as its text. */
	private fit(): void { this.element.style.width = `${Math.max(3, this.element.value.length) + 1}ch`; }

	/** Without this, the press would take away the selection that the focus has made. */
	private onPress = (e: MouseEvent): void => {
		const {element} = this;
		if (element.matches(':focus')) { return; }
		e.preventDefault();
		element.focus({preventScroll: true});
	};

	private onFocus = (): void => {
		this.isChanged = false;
		this.show();
	};

	private onInput = (): void => {
		const {draw, element, entry} = this, {value} = element, typed = draw.readout.typed.read(value, entry.unit);
		this.isChanged = true;
		this.fit();
		const isPossible = draw.enter(entry.name, typed) && (typed !== undefined || !value.trim());
		element.setAttribute('aria-invalid', `${!isPossible}`);
	};

	private onBlur = (): void => {
		this.isChanged = false;
		this.element.removeAttribute('aria-invalid');
		this.show();
		this.draw.settle();
	};

	private onKey = (e: KeyboardEvent): void => {
		const {draw, element} = this;
		if (e.isComposing || e.keyCode === 229 || e.key !== 'Enter' && e.key !== 'Escape') { return; }
		e.preventDefault();
		if (e.key === 'Escape') {
			draw.reject();
		} else if (element.ariaInvalid === 'true') {
			return;
		} else {
			draw.accept();
		}
		draw.map.getContainer().focus({preventScroll: true}); // the next number can be typed there too
	};
}
