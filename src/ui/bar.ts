import type {Draw} from '../draw.ts';
import {shield} from '../leaflet.ts';
import type {Entry} from '../tools/tool.ts';
import {Button} from './button.ts';
import {NumberInput} from './input.ts';
import {rowOf, type Reading} from './readout.ts';

/** A measurement in the bar. */
interface Row {
	element: HTMLElement;
	/** The part with the value, if people can't change that. */
	value: HTMLElement;
	inputs: NumberInput[];
}

/**
 * The bar at the bottom of the map. While drawing, it says what to do next, and has buttons for people without a
 * keyboard. It shows measurements where the label can't: while drawing with a finger, and of the selected shape. People
 * can type other numbers there, also while drawing.
 */
export class Bar {
	private readonly bar = document.createElement('div');
	private readonly rows = document.createElement('div');
	/** The final measurements, for screen readers. */
	private readonly status = document.createElement('div');
	private readonly hint = document.createElement('div');
	private readonly message = document.createElement('div');
	/** What the keys do. Screen readers know that from the map itself. */
	private readonly keys = document.createElement('div');
	private readonly freehand: Button;
	private readonly exact: Button;
	private readonly ok: Button;
	private readonly undo: Button;
	private readonly finish: Button;
	private readonly cancel: Button;
	/** What's in the rows now, by the names of the measurement and its fields. */
	private shown = new Map<string, Row>();
	/** Whether it shows the numbers that people can type while drawing. */
	private isOpen = false;
	/** The widest it has been during this drawing, in pixels. */
	private width = 0;

	constructor(private readonly draw: Draw) {
		const {bar, hint, keys, message, rows, status} = this, {text} = draw;
		this.freehand = new Button({
			icon: 'freehand', label: () => text.freehand, pressed: () => draw.freehand, visible: () => !!draw.drawing?.takesStrokes,
			run: () => { draw.freehand = !draw.freehand; }
		});
		this.exact = new Button({
			icon: 'ruler', label: () => text.exact, pressed: () => this.isOpen, visible: () => draw.fields.length > 0,
			run: () => { this.toggle(); }
		});
		this.ok = new Button({
			label: () => text.ok, enabled: () => draw.fields.some(field => field.isTyped), visible: () => this.isOpen,
			run: () => { draw.accept(); }
		});
		this.undo = new Button({icon: 'undo', label: () => text.undo, enabled: () => draw.canUndo, run: () => draw.undo()});
		this.finish = new Button({label: () => text.finish, enabled: () => draw.canFinish, run: () => draw.finish()}, 'ldk-primary');
		this.cancel = new Button({icon: 'close', label: () => text.cancel, run: () => draw.stop()});

		bar.className = 'ldk-bar';
		rows.className = 'ldk-rows';
		status.className = 'ldk-status';
		hint.className = 'ldk-hint';
		message.className = 'ldk-message';
		keys.className = 'ldk-keys';
		keys.setAttribute('aria-hidden', 'true');
		status.setAttribute('role', 'status');
		message.setAttribute('role', 'status');
		rows.append(this.ok.element);
		const words = document.createElement('div');
		words.className = 'ldk-sentences';
		words.append(message, keys);
		hint.append(words, this.freehand.element, this.exact.element, this.undo.element, this.finish.element, this.cancel.element);
		bar.append(rows, status, hint);
		shield(bar);
		// A press on a button would end typing right away. The number gets its unit then, and that can move the button away
		// from under the finger. So it ends with the click.
		bar.addEventListener('mousedown', e => { if (this.isTyping && isInButton(e)) { e.preventDefault(); } });
		bar.addEventListener('click', e => {
			if (this.isTyping && isInButton(e)) { draw.map.getContainer().focus({preventScroll: true}); }
		}, true);
		draw.map.getContainer().append(bar);
		draw.on('state', this.update, this);
		draw.on('measure', this.measure, this);
		draw.on('digit', this.type, this);
		draw.on('tell', this.tell, this);
		draw.on('tool', this.close, this);
		this.update();
	}

	destroy(): void {
		this.draw.off('state', this.update, this);
		this.draw.off('measure', this.measure, this);
		this.draw.off('digit', this.type, this);
		this.draw.off('tell', this.tell, this);
		this.draw.off('tool', this.close, this);
		this.bar.remove();
	}

	private get inputs(): NumberInput[] { return [...this.shown.values()].flatMap(row => row.inputs); }

	/** Whether one of the numbers has the focus. */
	private get isTyping(): boolean { return this.inputs.some(input => input.element.matches(':focus')); }

	/** Opens or closes the numbers for people to type, while drawing. */
	private toggle(): void {
		if (this.isOpen) { this.draw.reject(); }
		this.isOpen = !this.isOpen;
		this.update();
		if (this.isOpen) { this.inputs[0]?.element.focus({preventScroll: true}); }
	}

	private close(): void { this.isOpen = false; }

	/** Someone started to type a number on the map. It goes into the first field. */
	private type({digit}: {digit: string}): void {
		this.isOpen = !!this.draw.drawing;
		this.update();
		this.inputs[0]?.type(digit);
	}

	/** Screen readers read this out. */
	private tell({words}: {words: string}): void { write(this.status, words); }

	private update(): void {
		const {cancel, draw, finish, hint, keys, message, undo} = this, tool = draw.drawing, [layer] = draw.selected, {keysHint} = draw;
		this.show(tool ? tool.reading : layer ? draw.measure(layer) : null, false);
		hint.hidden = !tool && !keysHint;
		this.bar.hidden = this.rows.hidden && hint.hidden;
		this.bar.style.pointerEvents = tool ? '' : 'none'; // without buttons, don't block the map: a corner can be under it
		write(message, tool ? draw.say(tool.hint) : '');
		write(keys, keysHint ?? '');
		message.hidden = !tool;
		keys.hidden = !keysHint;
		cancel.element.hidden = !tool;
		for (const button of [this.freehand, this.exact, undo, finish]) { button.update(); }
		if (!tool) { this.exact.element.hidden = true; }
		undo.element.hidden = finish.element.hidden = !tool?.isOpen;
		this.keepWidth(!!tool);
	}

	/** Never gets narrower while drawing. Otherwise the buttons would move, and a second tap on Undo could hit Finish. */
	private keepWidth(isDrawing: boolean): void {
		const {bar} = this;
		this.width = isDrawing ? Math.max(this.width, bar.offsetWidth) : 0;
		bar.style.minWidth = `min(${this.width}px, 100% - 20px)`;
	}

	/** The shape is changing. That goes on until the next `state`. */
	private measure({measurements}: {measurements: Reading | null}): void {
		if (!measurements && !this.isOpen) { return; }
		this.show(measurements, !measurements?.problem);
	}

	private show(reading: Reading | null, isChanging: boolean): void {
		const {draw, draw: {readout}, isOpen, ok, rows, shown, status} = this, isDrawing = !!draw.drawing, problem = reading?.problem;
		const fields = isDrawing ? isOpen ? draw.fields : [] : problem ? [] : draw.fields.filter(({group}) => readout.shows(group));
		const isTurned = !!reading?.rotation && Math.round(reading.rotation * 10) % 3600 > 0; // most rectangles aren't
		const lines = reading && !problem ? readout.lines(isTurned ? reading : {...reading, rotation: undefined}) : [];

		// the numbers that people can type take the place of the same ones in words
		const names = [...new Set<string>([...readout.names, ...fields.map(field => field.group)])], next = new Map<string, Row>();
		if (problem) { next.set(`! ${problem}`, shown.get(`! ${problem}`) ?? {...problemRow(problem), inputs: []}); }
		for (const name of names) {
			const own = fields.filter(field => field.group === name), words = lines.find(line => line.name === name)?.value;
			if (!own.length && !words) { continue; }
			const key = [name, ...own.map(field => field.name)].join(' '), row = shown.get(key) ?? this.rowFor(name, own);
			next.set(key, row);
			if (own.length) { row.inputs.forEach((input, i) => { input.update(own[i]); }); } else { write(row.value, words ?? ''); }
		}
		this.shown = next;
		this.arrange([...next.values()].map(row => row.element));
		ok.update();
		rows.hidden = !next.size;
		if (!isChanging && !isOpen) {
			write(status, [...next.values()].map(({element, inputs, value}) => inputs.length ?
				`${element.firstChild?.textContent} ${inputs.map(input => input.words).join(' · ')}` :
				value === element ? value.textContent : `${element.firstChild?.textContent} ${value.textContent}`).join(', '));
		}
	}

	private rowFor(name: string, fields: Entry[]): Row {
		const {draw} = this, inputs = fields.map(field => new NumberInput(draw, field)), title = draw.say(name);
		const {element, value} = rowOf(title.charAt(0).toUpperCase() + title.slice(1)); // sizes of an app's own shapes are like `tips`
		inputs.forEach((input, i) => { value.append(...i ? [' · '] : [], input.element); });
		return {element, value, inputs};
	}

	/** Puts the rows in order. The others don't move, because someone who types in one of them would lose the focus. */
	private arrange(elements: HTMLElement[]): void {
		const {draw, ok, rows} = this, hadFocus = rows.matches(':focus-within');
		const old = Array.from(rows.children).filter(element => element !== ok.element && !elements.includes(element as HTMLElement));
		for (const element of old) { element.remove(); }
		elements.forEach((element, i) => { if (rows.children[i] !== element) { rows.insertBefore(element, rows.children[i] ?? null); } });
		if (hadFocus && !rows.matches(':focus-within')) { draw.map.getContainer().focus({preventScroll: true}); }
	}
}

const isInButton = ({target}: Event) => !!(target as Element).closest('button');

function problemRow(problem: string): Pick<Row, 'element' | 'value'> {
	const element = document.createElement('div');
	element.className = 'ldk-problem';
	element.textContent = problem;
	return {element, value: element};
}

/** Changes the text of an element, unless it says the same already. Screen readers would read it out again. */
function write(element: HTMLElement, words: string): void {
	if (words !== element.textContent) { element.textContent = words; }
}
