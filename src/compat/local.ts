import type {Text} from '../index.ts';
import type {LayerType} from './events.ts';

// The names and the English texts are from leaflet-draw 1.0.4: https://github.com/Leaflet/Leaflet.draw
// Copyright 2012-2017 Jacob Toye, Jon West, Smartrak, Leaflet. MIT license.

/**
 * The texts of leaflet-draw. Those that an app changes show in the toolbar and in the bar. The others are ours, because
 * there's more to say: `drawkit: {text: {…}}` in the options of the control has them all.
 */
export const drawLocal = {
	draw: {
		toolbar: {
			actions: {title: 'Cancel drawing', text: 'Cancel'},
			finish: {title: 'Finish drawing', text: 'Finish'},
			undo: {title: 'Delete last point drawn', text: 'Delete last point'},
			buttons: {
				polyline: 'Draw a polyline',
				polygon: 'Draw a polygon',
				rectangle: 'Draw a rectangle',
				circle: 'Draw a circle',
				marker: 'Draw a marker',
				circlemarker: 'Draw a circlemarker'
			}
		},
		handlers: {
			circle: {tooltip: {start: 'Click and drag to draw circle.'}, radius: 'Radius'},
			circlemarker: {tooltip: {start: 'Click map to place circle marker.'}},
			marker: {tooltip: {start: 'Click map to place marker.'}},
			polygon: {
				tooltip: {
					start: 'Click to start drawing shape.',
					cont: 'Click to continue drawing shape.',
					end: 'Click first point to close this shape.'
				}
			},
			polyline: {
				error: '<strong>Error:</strong> shape edges cannot cross!',
				tooltip: {
					start: 'Click to start drawing line.',
					cont: 'Click to continue drawing line.',
					end: 'Click last point to finish line.'
				}
			},
			rectangle: {tooltip: {start: 'Click and drag to draw rectangle.'}},
			simpleshape: {tooltip: {end: 'Release mouse to finish drawing.'}}
		}
	},
	edit: {
		toolbar: {
			actions: {
				save: {title: 'Save changes', text: 'Save'},
				cancel: {title: 'Cancel editing, discards all changes', text: 'Cancel'},
				clearAll: {title: 'Clear all layers', text: 'Clear All'}
			},
			buttons: {
				edit: 'Edit layers',
				editDisabled: 'No layers to edit',
				remove: 'Delete layers',
				removeDisabled: 'No layers to delete'
			}
		},
		handlers: {
			edit: {tooltip: {text: 'Drag handles or markers to edit features.', subtext: 'Click cancel to undo changes.'}},
			remove: {tooltip: {text: 'Click on a feature to remove.'}}
		}
	}
};

const english = structuredClone(drawLocal);

/** A text that the app has changed. Translations often replace the whole object, so it's the one on `L` that counts. */
function changed(path: string): string | undefined {
	const page = (globalThis as {L?: {drawLocal?: unknown}}).L?.drawLocal;
	const [now, before] = [page ?? drawLocal, english].map(texts =>
		path.split('.').reduce<unknown>((group, name) => (group as {[name: string]: unknown} | undefined)?.[name], texts));
	return typeof now === 'string' && now !== before ? now.replace(/<[^>]*>/g, '') : undefined;
}

type Paths = {[name in keyof Text]?: string};

const general: Paths = {
	cancel: 'draw.toolbar.actions.text',
	finish: 'draw.toolbar.finish.text',
	radius: 'draw.handlers.circle.radius',
	circleStart: 'draw.handlers.circle.tooltip.start',
	circleEnd: 'draw.handlers.simpleshape.tooltip.end',
	rectangleStart: 'draw.handlers.rectangle.tooltip.start',
	rectangleEnd: 'draw.handlers.simpleshape.tooltip.end',
	crossing: 'draw.handlers.polyline.error',
	removeShape: 'edit.toolbar.buttons.remove',
	clear: 'edit.toolbar.actions.clearAll.text'
};

const pathsFor = (type: string): Paths => type === 'marker' || type === 'circlemarker' ?
	{place: `draw.handlers.${type}.tooltip.start`} :
	{
		firstPoint: `draw.handlers.${type}.tooltip.start`,
		nextPoint: `draw.handlers.${type}.tooltip.cont`,
		lastPoint: `draw.handlers.${type}.tooltip.end`
	};

/** The texts that the app has changed, under the names that they have here. Some depend on what people draw. */
export function textsFor(type: string | null): Partial<Text> {
	const paths = {...general, ...type ? pathsFor(type) : {}};
	return Object.fromEntries(Object.entries(paths).flatMap(([name, path]) => {
		const text = changed(path);
		return text === undefined ? [] : [[name, text]];
	}));
}

/** The name of a button for drawing, if the app has changed it. */
export const buttonText = (type: LayerType): string | undefined => changed(`draw.toolbar.buttons.${type}`);
