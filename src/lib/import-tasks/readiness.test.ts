import { describe, expect, it } from 'vitest';
import {
	computeImportTaskBlockers,
	isTaskBrowserProvider,
	type ImportTaskReadinessInput,
	isImportTaskRunnable,
	providerRequiresDevice
} from './readiness';

/** A fully-runnable public-platform task on a server-side browser. */
const ready: ImportTaskReadinessInput = {
	platformId: 1,
	platformName: 'SvelteJobs',
	taskSearchUrl: null,
	platformSearchPageUrl: 'https://sveltejobs.com/jobs',
	platformLoginPageUrl: null,
	browserProvider: 'local',
	serverBrowserProvider: 'local',
	deviceConnected: false,
	deviceChosen: false
};

function keys(input: ImportTaskReadinessInput): string[] {
	return computeImportTaskBlockers(input).map((b) => b.key);
}

describe('providerRequiresDevice', () => {
	it('only the tunnel provider needs a user device', () => {
		expect(providerRequiresDevice('tunnel', 'local')).toBe(true);
		expect(providerRequiresDevice('local', 'local')).toBe(false);
	});

	it('falls back to the server default when the task has no provider', () => {
		expect(providerRequiresDevice(null, 'tunnel')).toBe(true);
		expect(providerRequiresDevice(null, 'local')).toBe(false);
	});
});

describe('isTaskBrowserProvider', () => {
	it('accepts the two providers a task may name', () => {
		for (const p of ['local', 'tunnel']) {
			expect(isTaskBrowserProvider(p), p).toBe(true);
		}
	});

	it('rejects the retired cloud providers', () => {
		expect(isTaskBrowserProvider('hosted')).toBe(false);
		expect(isTaskBrowserProvider('goLogin')).toBe(false);
	});

	it('rejects unknown strings and non-strings', () => {
		for (const p of ['', 'LOCAL', 'docker', null, undefined, 1, {}]) {
			expect(isTaskBrowserProvider(p), String(p)).toBe(false);
		}
	});
});

describe('computeImportTaskBlockers', () => {
	it('a fully-configured task has no blockers', () => {
		expect(computeImportTaskBlockers(ready)).toEqual([]);
		expect(isImportTaskRunnable(ready)).toBe(true);
	});

	it('names the device a task is set to, and one that is connected instead', () => {
		const offline = {
			...ready,
			browserProvider: 'tunnel',
			deviceConnected: false,
			deviceChosen: true,
			deviceName: 'Home server'
		};
		const [alone] = computeImportTaskBlockers(offline);
		expect(alone.title).toBe('Home server is not connected');
		expect(alone.detail).toContain('set to run on Home server');
		expect(alone.detail).not.toContain('is connected');

		const [other] = computeImportTaskBlockers({ ...offline, otherDeviceName: 'Laptop' });
		expect(other.detail).toContain('Laptop is connected.');
	});

	it('tells only a task that names a device to choose another', () => {
		const offline = { ...ready, browserProvider: 'tunnel' };
		expect(keys(offline)).toEqual(['device']);
		expect(computeImportTaskBlockers(offline)[0].detail).not.toContain('another device');
		const [named] = computeImportTaskBlockers({ ...offline, deviceChosen: true });
		expect(named.detail).toContain('choose another device');
	});

	it('says a shared device has to be chosen, and names one that is connected', () => {
		const offline = { ...ready, browserProvider: 'tunnel' };
		expect(computeImportTaskBlockers(offline)[0].detail).toContain('shared with you');
		const [shared] = computeImportTaskBlockers({ ...offline, otherDeviceName: "Sam's NAS" });
		expect(shared.detail).toContain("choose Sam's NAS");
	});

	it("stops a task on a shared device that runs only its owner's imports", () => {
		const theirs = {
			...ready,
			browserProvider: 'tunnel',
			deviceConnected: true,
			deviceChosen: true,
			deviceName: "Sam's laptop",
			deviceOwnerOnly: true
		};
		const blockers = computeImportTaskBlockers(theirs);
		expect(blockers.map((b) => b.key)).toEqual(['device']);
		expect(blockers[0].title).toBe("Sam's laptop runs only its owner's imports");
		expect(keys({ ...theirs, browserProvider: 'local' })).toEqual([]);
	});

	it('flags a missing platform and stops there', () => {
		expect(keys({ ...ready, platformId: null })).toEqual(['platform']);
	});

	it('blocks every task on a paused platform, feeds included, and says which', () => {
		const paused = { ...ready, platformStatus: 'paused' };
		expect(keys(paused)).toEqual(['paused']);
		expect(keys({ ...paused, fetchMode: 'feed' })).toEqual(['paused']);
		expect(keys({ ...paused, platformSearchPageUrl: null, browserProvider: 'tunnel' })).toEqual([
			'paused'
		]);
		expect(computeImportTaskBlockers(paused)[0].detail).toContain('SvelteJobs is paused');
	});

	it('runs on a draft platform: user-added sites are drafts', () => {
		expect(keys({ ...ready, platformStatus: 'draft' })).toEqual([]);
	});

	it('flags a missing search URL when neither task nor platform has one', () => {
		expect(keys({ ...ready, platformSearchPageUrl: null })).toEqual(['search_url']);
		// A task-level search URL satisfies the requirement on its own.
		expect(
			keys({
				...ready,
				platformSearchPageUrl: null,
				taskSearchUrl: 'https://sveltejobs.com/jobs?q=svelte'
			})
		).toEqual([]);
	});

	it('accepts the platform base URL for a site with no search entry page', () => {
		// Curated-listing sites (SvelteJobs, X-Team) have no search form: their
		// landing page is the job list, so `url` is a legitimate starting point.
		// The worker and the run endpoint fall back the same way.
		expect(
			keys({
				...ready,
				platformSearchPageUrl: null,
				platformUrl: 'https://sveltejobs.com/'
			})
		).toEqual([]);
	});

	it('still flags a missing search URL when the platform has no URL either', () => {
		expect(keys({ ...ready, platformSearchPageUrl: null, platformUrl: null })).toEqual([
			'search_url'
		]);
	});

	it('requires a connected device only for the tunnel provider', () => {
		const tunnel = {
			...ready,
			browserProvider: 'tunnel',
			deviceConnected: false
		};
		expect(keys(tunnel)).toEqual(['device']);
		expect(keys({ ...tunnel, deviceConnected: true })).toEqual([]);
	});

	// The server holds no platform passwords (2026-11-14): the user signs in
	// once in the browser, and a lapsed session is a run-time stop, not a
	// reason to refuse the start.
	it('blocks a browser import on an install without it, and says nothing else', () => {
		const blockers = computeImportTaskBlockers({
			...ready,
			platformSearchPageUrl: null,
			browserProvider: 'tunnel',
			browserImportAvailable: false
		});
		expect(blockers.map((b) => b.key)).toEqual(['browser_import']);
		expect(blockers[0].detail).toContain('SvelteJobs publishes no feed');
	});

	it('runs a feed import on an install without browser import', () => {
		expect(keys({ ...ready, fetchMode: 'feed', browserImportAvailable: false })).toEqual([]);
	});

	it('takes browser import as there when the caller does not say', () => {
		expect(keys({ ...ready, browserImportAvailable: undefined })).toEqual([]);
	});

	it('never blocks a gated platform on a saved login', () => {
		const gated = {
			...ready,
			platformLoginPageUrl: 'https://linkedin.com/login'
		};
		expect(keys(gated)).toEqual([]);
		expect(
			keys({
				...gated,
				browserProvider: 'tunnel',
				deviceConnected: false
			})
		).toEqual(['device']);
	});
});
