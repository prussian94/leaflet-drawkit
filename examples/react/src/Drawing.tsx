import {useEffect, useRef} from 'react';
import {useMap} from 'react-leaflet';
import {Draw, DrawToolbar, type DrawOptions, type DrawToolbarOptions, type ShapeCollection} from 'leaflet-drawkit';

interface Props {
	/** The shapes to start with. After that, the drawing keeps them itself, and `onChange` tells what's in it. */
	initial?: ShapeCollection;
	/** Someone has added, changed or removed a shape, or undone that. */
	onChange?: (shapes: ShapeCollection) => void;
	/** The drawing, to call its methods, or `null` when it's gone. */
	onReady?: (draw: Draw | null) => void;
	options?: DrawOptions;
	toolbar?: DrawToolbarOptions;
}

/** Drawing tools for a map of react-leaflet. It goes inside of a `MapContainer`. */
export function Drawing(props: Props) {
	const map = useMap(), latest = useRef(props);
	useEffect(() => { latest.current = props; }); // new functions don't have to start everything again

	useEffect(() => {
		const {initial, onReady, options, toolbar} = latest.current;
		const draw = new Draw(map, options);
		new DrawToolbar(draw, toolbar).addTo(map);
		if (initial) { draw.load(initial); }

		const change = () => latest.current.onChange?.(draw.toGeoJSON());
		draw.on({create: change, update: change, remove: change});
		onReady?.(draw);
		return () => {
			onReady?.(null);
			draw.destroy(); // its toolbar goes too
		};
	}, [map]);
	return null;
}
