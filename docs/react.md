# Use it with React

This component adds a drawing to a map of [react-leaflet](https://react-leaflet.js.org/). Copy it into your app, as [Drawing.tsx](../examples/react/src/Drawing.tsx):

```tsx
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
```

It goes inside of the map:

```tsx
import {useState} from 'react';
import {MapContainer, TileLayer} from 'react-leaflet';
import type {Draw} from 'leaflet-drawkit';
import 'leaflet/dist/leaflet.css';
import 'leaflet-drawkit/style.css';
import {Drawing} from './Drawing';

export function App() {
	const [draw, setDraw] = useState<Draw | null>(null);
	return <>
		<MapContainer center={[41, 29]} zoom={13} style={{height: 500}}>
			<TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
			<Drawing onReady={setDraw} onChange={shapes => console.log(shapes)} />
		</MapContainer>
		<button onClick={() => draw?.start('polygon')}>Draw a polygon</button>
	</>;
}
```

- **The drawing keeps its own shapes.** `initial` is only what it starts with, and `onChange` tells you what's in it now. To replace the shapes later, call `draw.load(shapes)`.
- **Options count when the component appears.** To change them later, use the [properties of `Draw`](api.md#properties), such as `draw.units = 'imperial'`.
- **Without react-leaflet,** make the map and the drawing in the same effect, and call `draw.destroy()` and `map.remove()` when it ends.
- **Leaflet 2.0** needs the beta of react-leaflet 6. The component is the same.

[examples/react](../examples/react) is a complete app with a list of the shapes, which it saves in the browser:

```sh
cd examples/react
npm install
npm run dev
```
