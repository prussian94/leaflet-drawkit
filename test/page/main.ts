import {loadLeaflet} from '../../demo/leaflet.ts';

// index.html?leaflet=1&renderer=canvas
const query = new URLSearchParams(location.search);
await loadLeaflet(query.get('leaflet') === '1' ? '1' : '2');
await import('./app.ts');
