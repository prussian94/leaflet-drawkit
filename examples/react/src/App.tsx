import {useEffect, useState} from 'react';
import {MapContainer, TileLayer} from 'react-leaflet';
import type {Draw, ShapeCollection} from 'leaflet-drawkit';
import {Drawing} from './Drawing';

const SAVED = 'shapes';

const read = (): ShapeCollection => JSON.parse(localStorage.getItem(SAVED) ?? 'null') ?? {type: 'FeatureCollection', features: []};

export function App() {
	const [shapes, setShapes] = useState(read), [draw, setDraw] = useState<Draw | null>(null);
	useEffect(() => { localStorage.setItem(SAVED, JSON.stringify(shapes)); }, [shapes]);

	return <>
		<MapContainer center={[41.01, 28.97]} zoom={12}>
			<TileLayer
				url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
				attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
			/>
			<Drawing initial={shapes} onChange={setShapes} onReady={setDraw} />
		</MapContainer>
		<aside>
			<h1>Shapes</h1>
			<button onClick={() => draw?.start('rectangle')}>Draw a rectangle</button>
			<ul>
				{shapes.features.map(({geometry, id, properties}) => <li key={id}>
					<button onClick={() => draw?.select(draw.get(id) ?? null)}>{properties.shape?.type ?? geometry.type}</button>
				</li>)}
			</ul>
		</aside>
	</>;
}
