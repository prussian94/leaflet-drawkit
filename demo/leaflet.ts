/** Adds one of the two Leaflet versions to the page. */
export async function loadLeaflet(version: '1' | '2'): Promise<void> {
	const folder = `leaflet-${version}`;
	const style = document.createElement('link');
	style.rel = 'stylesheet';
	style.href = `${folder}/leaflet.css`;
	const script = document.createElement('script');
	script.src = `${folder}/${version === '1' ? 'leaflet' : 'leaflet-global'}.js`;

	await Promise.all([style, script].map(element => new Promise((resolve, reject) => {
		element.onload = resolve;
		element.onerror = () => { reject(new Error(`Leaflet ${version} didn't load.`)); };
		document.head.prepend(element); // before our own styles
	})));
}
