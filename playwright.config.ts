import {defineConfig} from '@playwright/test';

const browsers = ['chromium', 'firefox', 'webkit'] as const;

// The tests themselves run with both versions of Leaflet, see test/browser/app.ts.
export default defineConfig({
	testDir: 'test/browser',
	fullyParallel: true,
	timeout: 10_000,
	forbidOnly: !!process.env.CI,
	reporter: process.env.CI ? [['dot'], ['github']] : 'dot', // the second one shows on GitHub's page which tests failed
	workers: '65%',
	use: {baseURL: 'http://127.0.0.1:5187', viewport: {width: 1000, height: 640}},
	globalSetup: './test/browser/setup.ts',
	projects: [
		...browsers.map(browserName => ({name: browserName, testIgnore: 'speed.spec.ts', use: {browserName}})),
		// after all others, because they would slow it down
		...browsers.map(browserName => ({
			name: `${browserName} speed`, testMatch: 'speed.spec.ts', dependencies: [...browsers], workers: 1, use: {browserName}
		}))
	]
});
