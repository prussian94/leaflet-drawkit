import {build, preview} from 'vite';

/** Builds everything that the tests use, and serves the two pages while they run. */
export default async function setup(): Promise<() => Promise<unknown>> {
	for (const mode of ['lib', 'compat', 'page', 'demo']) { await build({mode, logLevel: 'warn'}); }
	const servers = await Promise.all(['page', 'demo'].map(mode => preview({mode, logLevel: 'warn'})));
	return () => Promise.all(servers.map(server => server.close()));
}
