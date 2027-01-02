import { browser } from '$app/env';
import { hasTokenPath, withoutAddressSecrets } from '#lib/monitoring/address-secrets.ts';
import { getWindowVariable } from './window';

/**
 * The Umami script is loaded with `defer` in +layout.svelte, so an early
 * track() call from a component's onMount may fire before
 * window.umami exists. Queue calls until the script is ready, then drain.
 */

type UmamiApi = {
	track?: (name: string, data?: EventData) => void;
};

const pendingCalls: Array<(umami: UmamiApi) => void> = [];
let drained = false;

function tryDrain(): boolean {
	const umami = getWindowVariable('umami') as UmamiApi | null;
	if (!umami || typeof umami.track !== 'function') return false;
	for (const fn of pendingCalls) {
		try {
			fn(umami);
		} catch {
			// Swallow — analytics failures must never affect the app.
		}
	}
	pendingCalls.length = 0;
	drained = true;
	return true;
}

function enqueue(fn: (umami: UmamiApi) => void): void {
	if (!browser) return;
	if (drained) {
		const umami = getWindowVariable('umami') as UmamiApi | null;
		if (umami) {
			try {
				fn(umami);
			} catch {
				// Swallow.
			}
			return;
		}
		drained = false;
	}
	pendingCalls.push(fn);
	if (tryDrain()) return;
	// Poll briefly: the deferred Umami script usually finishes within a few
	// hundred ms of page mount. Cap at ~5s so a missing/blocked script
	// doesn't leak intervals forever.
	let attempts = 0;
	const interval = setInterval(() => {
		attempts += 1;
		if (tryDrain() || attempts > 25) {
			clearInterval(interval);
		}
	}, 200);
}

/**
 * Properties attached to an event (Umami "event data"). Keep them to small
 * enumerations — a plan id, which page a click came from, an error code — and
 * never an address, a name or free text: Umami stores them verbatim.
 */
export type EventData = Record<string, string | number | boolean>;

export function track(name: string, data?: EventData): void {
	enqueue((umami) => {
		if (typeof umami.track !== 'function') return;
		// Called with one argument when there is no data, exactly as before, so
		// existing events are recorded identically.
		if (data) umami.track(name, data);
		else umami.track(name);
	});
}

/**
 * Whether a visit to this page may be counted. Not where the address is what opens
 * it (a share link, an invitation): the statistics would keep it (SEC-015).
 */
export function countsVisit(
	routeId: string | null,
	url: { searchParams: Pick<URLSearchParams, 'has'> }
): boolean {
	return !routeId?.includes('[token]') && !url.searchParams.has('t');
}

type StatisticsPayload = { url?: string; referrer?: string; title?: string };

/** What comes after these in an address names somebody, or something of theirs. */
const NAMED = /\/(p|blog|work|admin\/users|jobs\/import\/add)\/[^/]+/g;
/** A part of an address with a digit in it is the number of a record. */
const NUMBERED = /\/[^/]*\d[^/]*/g;

/**
 * The path as the kind of page it is: `/applications/…` and not whose. With the
 * number, the database says which account the whole visit was. The same rule is
 * in sjs-ops umami/forget-records.sh, for what was stored before it.
 */
function kindOfPage(path: string): string {
	return path.replace(NAMED, '/$1/…').replace(NUMBERED, '/…');
}

/** The address as a kind of page, with only the part of its query that names a campaign. */
function countedAddress(address: string): string {
	const query = new URLSearchParams(address.split('#')[0].split('?')[1] ?? '');
	for (const name of [...query.keys()]) if (!name.startsWith('utm_')) query.delete(name);
	const [, origin = '', path] = /^(https?:\/\/[^/]*)?(.*)$/s.exec(
		withoutAddressSecrets(address.split(/[?#]/)[0])
	)!;
	return origin + kindOfPage(path) + (query.size ? `?${query}` : '');
}

/**
 * What the script passes everything it is about to send through. A query can hold a
 * token too (an invitation's, a password reset's), and somebody can go on to a page
 * `countsVisit` leaves out without the script loading again. The title goes: it can
 * name a job, a project or a person. Null sends nothing.
 */
export function countedPayload<T extends StatisticsPayload>(_type: string, payload: T): T | null {
	if (payload.url && hasTokenPath(payload.url)) return null;
	return {
		...payload,
		title: undefined,
		...(payload.url && { url: countedAddress(payload.url) }),
		...(payload.referrer && { referrer: countedAddress(payload.referrer) })
	};
}
