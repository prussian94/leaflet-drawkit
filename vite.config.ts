import {cpSync, readFileSync, writeFileSync} from 'node:fs';
import {mergeConfig, type Plugin, type UserConfig} from 'vite';
import {defineConfig} from 'vitest/config';

const leaflets = ['leaflet', 'leaflet-v2'];
const versions = leaflets.map(name => (JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')) as {version: string}).version);

/** A folder for both Leaflet versions, which Vite serves as it is. After an update, it's another folder. */
const vendor = `node_modules/.vendor/${versions.join('-')}`;

/**
 * The demo and the test page choose their Leaflet version when they load. They add that version's script to the page,
 * so our code has to use the global `L` instead of the installed package.
 */
function leafletFromPage(): Plugin {
	return {
		name: 'leaflet-from-page',
		enforce: 'pre',
		config() {
			const files = /(dist|leaflet\.js|leaflet-global\.js|leaflet\.css|images|\.png|\.svg)$/;
			leaflets.forEach((name, i) => {
				cpSync(`node_modules/${name}/dist`, `${vendor}/leaflet-${i + 1}`, {
					recursive: true,
					force: false, // another server may be using the files that are there already
					filter: path => files.test(path)
				});
			});
		},
		// `map: null` says that the lines stay where they are, for the debugger
		transform: code => ({code: code.replace("import * as L from 'leaflet';", 'const L = window.L;'), map: null})
	};
}

const page = (root: string): UserConfig => ({
	root,
	base: './',
	publicDir: `${import.meta.dirname}/${vendor}`,
	plugins: [leafletFromPage()]
});

/** A part of the package: an ES module, and a script for pages without a build step. */
const library = (entry: string, name: string, file: string): UserConfig => ({
	publicDir: false,
	build: {
		target: 'es2022',
		sourcemap: true,
		lib: {entry, name, formats: ['es', 'iife'], fileName: format => format === 'es' ? `${file}.js` : `${file}.global.js`},
		rolldownOptions: {
			external: ['leaflet', '../index.ts'], // the second one is for the import from leaflet-draw, which isn't a copy of all this
			output: {
				exports: 'named',
				globals: id => id === 'leaflet' ? 'L' : 'Drawkit',
				paths: id => id === 'leaflet' ? id : './leaflet-drawkit.js',
				charset: 'ascii' // so that "m²" is right on pages that don't say which character set they use
			}
		}
	}
});

const configs: {[mode: string]: UserConfig} = {
	lib: {
		...library('src/index.ts', 'Drawkit', 'leaflet-drawkit'),
		plugins: [{
			name: 'style',
			closeBundle() {
				// pages without a build step load this as it is, and comments are a third of it
				writeFileSync('dist/style.css', readFileSync('src/style.css', 'utf8').replace(/\/\*.*?\*\/\n+/gs, ''));
				writeFileSync('dist/style.css.d.ts', 'export {};\n'); // TypeScript checks imports of styles too
			}
		}]
	},

	/** The API of leaflet-draw. Build it after the library, because that empties the folder. */
	compat: mergeConfig(library('src/compat/index.ts', 'DrawkitCompat', 'compat'), {build: {emptyOutDir: false}}),

	/** A bare page for the browser tests. */
	page: {
		...page('test/page'),
		build: {outDir: `${import.meta.dirname}/node_modules/.test-page`, emptyOutDir: true, target: 'es2022', sourcemap: 'inline'},
		preview: {host: '127.0.0.1', port: 5187, strictPort: true}
	},

	/** The mode that Vitest runs in. */
	test: {
		test: {dir: 'test/unit'}
	}
};

const demo: UserConfig = {
	...page('demo'),
	build: {outDir: '../demo-dist', emptyOutDir: true, target: 'es2022'},
	preview: {host: '127.0.0.1', port: 5188, strictPort: true}
};

export default defineConfig(({mode}) => configs[mode] ?? demo);
