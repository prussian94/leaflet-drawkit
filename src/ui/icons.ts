// Drawn on a grid of 24 by 24.
const icons: {[name: string]: string} = {
	select: '<path d="m5 3 14 8-6 2-3 6z"/>',
	line: '<path d="m7 17 3-8 5 6 3-8"/><circle cx="6" cy="19" r="2"/><circle cx="19" cy="5" r="2"/>',
	polygon: '<path d="m12 4 8 6-3 10H7L4 10z"/>',
	rectangle: '<path d="M4 6h16v12H4z"/>',
	circle: '<circle cx="12" cy="12" r="8"/>',
	ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6"/>',
	arc: '<path d="M4 15a8 8 0 0 1 16 0"/><circle cx="4" cy="17" r="2"/><circle cx="20" cy="17" r="2"/>',
	sector: '<path d="M2 9a18 18 0 0 1 20 0l-5 9a9 9 0 0 0-10 0z"/>',
	arrow: '<path d="M5 19 19 5m-9 0h9v9"/>',
	corridor: '<path d="M3 16h6l6-9h6M3 21h9l6-9h3"/>',
	orbit: '<path d="M7 20a4 4 0 0 1-3-7l7-7c1-1 2-2 4-2h2a4 4 0 0 1 0 8h-1l-6 7c-1 1-2 1-3 1z"/>',
	marker: '<path d="M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11z"/><circle cx="12" cy="10" r="2"/>',
	circleMarker: '<circle cx="12" cy="12" r="4" fill="currentcolor"/>',
	multiPoint: '<path d="M8 14c-3-3-4-5-4-7a4 4 0 0 1 8 0c0 2-1 4-4 7zm8 7c-3-3-4-5-4-7a4 4 0 0 1 8 0c0 2-1 4-4 7z"/>',
	text: '<path d="M5 8V5h14v3M12 5v14m-3 0h6"/>',
	cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8 8l12 11M8 16 20 5"/>',
	split: '<path d="M9 5H4v14h5m6-14h5v14h-5M12 2v20"/>',
	merge: '<path d="M4 4h11v5h5v11H9v-5H4z"/>',
	freehand: '<path d="m4 20 1-5L16 4l4 4L9 19zM13 7l4 4"/>',
	undo: '<path d="M8 5 4 9l4 4M4 9h11a5 5 0 0 1 0 10H9"/>',
	redo: '<path d="m16 5 4 4-4 4m4-4H9a5 5 0 0 0 0 10h6"/>',
	remove: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13m-8 4v5m4-5v5"/>',
	clear: '<path d="M2 7h12M6 7V4h4v3M3 7l1 13h8l1-13m4 1h5m-5 5h4m-5 5h3"/>',
	snap: '<path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0zm0 4h4m6 0h4"/>',
	ruler: '<path d="M3 8h18v8H3zm4 0v3m3-3v4m4-4v3m3-3v4"/>',
	close: '<path d="m6 6 12 12M18 6 6 18"/>'
};

/** An icon as SVG, by its name or by what's inside of it. A shape without one gets the polygon. */
export function icon(icon: string): string {
	const inside = icons[icon] ?? (icon.startsWith('<') ? icon : icons.polygon);
	return `<svg class="ldk-icon" viewBox="0 0 24 24" aria-hidden="true">${inside}</svg>`;
}
