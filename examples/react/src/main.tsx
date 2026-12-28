import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import 'leaflet-drawkit/style.css';
import './style.css';
import {App} from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
