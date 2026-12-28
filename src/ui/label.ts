import type {LatLng, Map as LeafletMap} from 'leaflet';
import type {Reading, Readout} from './readout.ts';

/** How far the label is from its place, in pixels. */
const GAP = {mouse: 16, touch: 30};
/** How close it can come to the edges of the map. */
const MARGIN = 4;
/** The part of the map that the bar at the bottom takes up. */
const BAR = 80;

/** The measurements next to the point that's being placed or moved. */
export class Label {
	private readonly element = document.createElement('div');
	/** What it shows, if anything. */
	reading: Reading | null = null;
	private at: LatLng | null = null;
	private touch = false;
	private zooming = false;

	constructor(private readonly map: LeafletMap, private readonly readout: Readout) {
		const {element} = this;
		element.className = 'ldk-label';
		element.hidden = true;
		element.setAttribute('aria-hidden', 'true'); // it changes all the time, and the bar has the final numbers
		map.getContainer().append(element);
		map.on('move', this.onMove, this); // at the end of a zoom too
		map.on('zoomanim', this.onZoom, this);
	}

	destroy(): void {
		this.map.off('move', this.onMove, this);
		this.map.off('zoomanim', this.onZoom, this);
		this.element.remove();
	}

	/** Shows measurements next to a place, or hides the label. */
	show(reading: Reading | null, at: LatLng | null = null, touch = false): void {
		this.reading = reading;
		this.at = at;
		this.touch = touch;
		this.update();
	}

	/** Writes the measurements again, for example in other units. */
	update(): void {
		this.element.replaceChildren(...this.reading ? this.readout.rows(this.reading) : []);
		this.place();
	}

	private onMove(): void {
		this.zooming = false;
		this.place();
	}

	/** While the map zooms, things aren't where Leaflet says. */
	private onZoom(): void {
		this.zooming = true;
		this.element.hidden = true;
	}

	private place(): void {
		const {element, map, touch} = this, size = map.getSize();
		const at = this.at && !this.zooming && element.childElementCount ? map.latLngToContainerPoint(this.at) : null;
		element.hidden = !at || at.x < 0 || at.y < 0 || at.x > size.x || at.y > size.y;
		if (!at || element.hidden) { return; }

		// below the mouse and to the right, if there's room; above a finger, because the hand hides what's below
		const {x, y} = at, {offsetWidth: width, offsetHeight: height} = element, gap = touch ? GAP.touch : GAP.mouse;
		const wanted = touch ? x - width / 2 : x + gap + width > size.x ? x - gap - width : x + gap;
		const left = Math.max(MARGIN, Math.min(wanted, size.x - width - MARGIN));
		const isBelow = y - gap - height < 0 || !touch && y + gap + height <= size.y - BAR;
		const top = isBelow ? y + gap : Math.max(MARGIN, Math.min(y - gap, size.y - BAR) - height);
		element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
	}
}
