import {icon} from './icons.ts';

export interface ButtonOptions {
	/** The icon to show, by its name or as SVG. Without one, the button shows its label. */
	icon?: string;
	label: () => string;
	/** The keys that do the same. */
	keys?: string;
	/** For a button that stays pressed. */
	pressed?: () => boolean;
	enabled?: () => boolean;
	visible?: () => boolean;
	run: () => void;
}

/** A button that reads its state from functions whenever `update` is called. */
export class Button {
	readonly element = document.createElement('button');

	constructor(private readonly options: ButtonOptions, className = '') {
		const {element} = this;
		element.type = 'button';
		element.className = `ldk-button ${className}`;
		if (options.icon) { element.innerHTML = icon(options.icon); }
		element.addEventListener('click', () => { if (this.enabled) { options.run(); } });
		// a press here would end typing a text on the map, although Cancel for example should do something else
		element.addEventListener('mousedown', e => {
			if ((element.getRootNode() as Document).activeElement?.matches('.ldk-words')) { e.preventDefault(); }
		});
		this.update();
	}

	get enabled(): boolean { return this.options.enabled?.() ?? true; }

	update(): void {
		const {element, options} = this, label = options.label();
		if (options.icon) {
			element.setAttribute('aria-label', label);
			element.dataset.tip = options.keys ? `${label} (${options.keys})` : label;
		} else {
			element.textContent = label;
		}
		if (options.pressed) { element.setAttribute('aria-pressed', `${options.pressed()}`); }
		// a button that's really disabled would lose the focus, and the keyboard user their place
		element.setAttribute('aria-disabled', `${!this.enabled}`);
		if (options.visible) { element.hidden = !options.visible(); }
	}
}
