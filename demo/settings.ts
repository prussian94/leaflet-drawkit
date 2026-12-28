/** What can be switched in the panel. The Leaflet version and the renderer are in the address, so they can be shared. */
export interface Settings {
	leaflet: '1' | '2';
	renderer: 'svg' | 'canvas';
	theme: 'light' | 'dark';
	units: 'metric' | 'imperial' | 'nautical';
	/** Whether the tool stays for the next shape. */
	repeat: 'yes' | 'no';
	/** Whether the edges of a shape can cross each other. */
	crossing: 'yes' | 'no';
	/** Whether points go to corners and edges that are close. */
	snap: 'yes' | 'no';
}

/** These stay for the next visit. */
const kept = ['theme', 'units', 'repeat', 'crossing', 'snap'] as const;

const query = new URLSearchParams(location.search);
const read = <N extends typeof kept[number]>(name: N, otherwise: Settings[N]) =>
	(localStorage.getItem(`drawkit-${name}`) ?? otherwise) as Settings[N];

export const settings: Settings = {
	leaflet: query.get('leaflet') === '1' ? '1' : '2',
	renderer: query.get('renderer') === 'canvas' ? 'canvas' : 'svg',
	theme: read('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
	units: read('units', 'metric'),
	repeat: read('repeat', 'no'),
	crossing: read('crossing', 'yes'),
	snap: read('snap', 'yes')
};

export function keep(settings: Settings): void {
	for (const name of kept) { localStorage.setItem(`drawkit-${name}`, settings[name]); }
}
