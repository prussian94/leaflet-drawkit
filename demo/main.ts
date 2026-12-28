import {loadLeaflet} from './leaflet.ts';
import {settings} from './settings.ts';

document.documentElement.style.colorScheme = settings.theme;
await loadLeaflet(settings.leaflet);
await import('./app.ts'); // this needs Leaflet to be there already
