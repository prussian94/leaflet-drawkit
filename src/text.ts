/** Every text that the library shows. To translate it, pass your own texts to `Draw`. */
export const defaultText = {
	toolbar: 'Drawing tools',
	select: 'Select',
	line: 'Line',
	polygon: 'Polygon',
	rectangle: 'Rectangle',
	circle: 'Circle',
	ellipse: 'Ellipse',
	arc: 'Arc',
	sector: 'Sector',
	arrow: 'Arrow',
	corridor: 'Corridor',
	orbit: 'Orbit',
	marker: 'Marker',
	circleMarker: 'Dot',
	multiPoint: 'Marker group',
	text: 'Text',
	cut: 'Cut out',
	split: 'Split',
	merge: 'Merge',
	undo: 'Undo',
	redo: 'Redo',
	removeShape: 'Delete shape',
	removePoint: 'Delete point',
	clear: 'Delete all',
	finish: 'Finish',
	cancel: 'Cancel',
	snap: 'Snapping',
	exact: 'Type numbers',
	freehand: 'Draw by hand',
	ok: 'OK',

	// for the keyboard
	drawKeys: 'Arrow keys move the cross, Enter clicks there',
	pickKeys: 'Arrow keys choose a shape, Enter selects it',
	moveKeys: 'Arrow keys move it',

	// for screen readers
	map: 'Map',
	shapes: 'Drawn shapes',
	shape: '{shape}, {number} of {total}',
	whole: 'Whole shape',

	// for screen readers, on the handles of a shape
	corner: 'Point {number} of {total}',
	side: 'Side {number} of {total}',
	rotate: 'Rotate',
	center: 'Center',
	edge: 'Edge {number} of {total}',
	start: 'Start',
	end: 'End',
	radiusX: 'Radius across',
	radiusY: 'Radius along',
	innerRadius: 'Inner radius',
	outerRadius: 'Outer radius',

	// what to do next while drawing
	firstPoint: 'Place the first point',
	nextPoint: 'Place the next point',
	lastPoint: 'Place more points, or finish',
	place: 'Place it on the map',
	rectangleStart: 'Drag from corner to corner, or place the first corner',
	rectangleEnd: 'Place the opposite corner',
	circleStart: 'Drag from the center outward, or place the center',
	circleEnd: 'Place a point on the edge',
	centerFirst: 'Place the center',
	setSize: 'Move away from the center to set the size',
	setStart: 'Place the start of the arc',
	setEnd: 'Place the end of the arc',
	setInner: 'Set the inner radius and the start',
	setOuter: 'Set the outer radius and the end',
	setWidth: 'Move away from the line to set the width',
	typeText: 'Type the text, and then finish',
	strokeStart: 'Hold down and draw',
	cutStart: 'Draw around what to cut out',
	splitStart: 'Draw a line through a shape',
	mergeFirst: 'Choose the first shape',
	mergeNext: 'Choose a shape to add, or finish',

	/** Why a point can't go somewhere, if a shape doesn't allow it. */
	crossing: 'Edges can\'t cross',

	// why nothing has changed
	cantCut: 'There\'s no shape to cut here',
	cantSplit: 'The line has to go all the way through a shape',
	cantMerge: 'Areas and lines can\'t be merged',

	// names of measurements
	segment: 'Segment',
	length: 'Length',
	width: 'Width',
	height: 'Height',
	radius: 'Radius',
	rotation: 'Rotation',
	angle: 'Angle',
	direction: 'Direction',
	perimeter: 'Perimeter',
	area: 'Area',
	position: 'Position'
};

export type Text = typeof defaultText;
