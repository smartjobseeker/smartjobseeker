import { ashby } from './providers/ashby.js';
import { greenhouse } from './providers/greenhouse.js';
import { himalayas } from './providers/himalayas.js';
import { jobicy } from './providers/jobicy.js';
import { lever } from './providers/lever.js';
import { recruitee } from './providers/recruitee.js';
import { remoteok } from './providers/remoteok.js';
import { weWorkRemotely } from './providers/we-work-remotely.js';
import type { AtsFetcher, AtsProvider } from './types.js';

export * from './types.js';
export { mergeOfficeCopies } from './merge.js';
export { countryFromLocation, countryFromLocations } from './geo.js';

export const FETCHERS: Record<AtsProvider, AtsFetcher> = {
	greenhouse,
	lever,
	ashby,
	recruitee,
	remoteok,
	'we-work-remotely': weWorkRemotely,
	himalayas,
	jobicy
};

/**
 * The gap between two requests to the same provider from one address. Recruitee
 * answered 92% 429 at 12 concurrent and 79% OK at 3 with half a second between
 * (spike, 2026-09-04); the others have shown no limit at that pace, and there
 * is no reason to find one.
 */
export const PROVIDER_DELAY_MS: Record<AtsProvider, number> = {
	greenhouse: 250,
	lever: 250,
	ashby: 250,
	recruitee: 500,
	// One request per sweep: the whole feed is one board.
	remoteok: 1000,
	// One board too; its feeds are fetched a second apart inside the fetch.
	'we-work-remotely': 1000,
	himalayas: 1000,
	jobicy: 1000
};

export function fetcherFor(provider: string): AtsFetcher {
	const f = FETCHERS[provider as AtsProvider];
	if (!f) throw new Error(`Unknown ATS provider: ${provider}`);
	return f;
}
