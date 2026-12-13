/**
 * The small logo of a job site, fetched by our server and kept in memory.
 *
 * The browser used to load these straight from Google's favicon service, so
 * Google saw every visitor's IP address and the privacy text had to say so.
 * Now our server asks Google instead and serves the icon itself: Google sees
 * only our server, and the page loads images from our own origin alone.
 *
 * The server only ever calls Google, never the job site, so a site a user adds
 * cannot make us fetch an internal address. A hostname is the only thing that
 * leaves us.
 *
 * The cache is in memory: the icons are a few KB each and there are a few
 * dozen sites, so a restart refetching them costs nothing. The browser keeps
 * its own copy for a week as well (see the route).
 */

const FAVICON_SERVICE = 'https://www.google.com/s2/favicons';

/** How long a fetched icon is served before we ask again. */
const HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** How long "Google has no icon for this site" or a failed fetch is believed. */
const MISS_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
/** An icon bigger than this is not a favicon; refuse it rather than keep it. */
const MAX_BYTES = 256 * 1024;
/** Users can add sites, so the cache is bounded; the oldest entry goes first. */
const MAX_ENTRIES = 500;
const RASTER_TYPES = new Set([
	'image/png',
	'image/jpeg',
	'image/gif',
	'image/webp',
	'image/x-icon',
	'image/vnd.microsoft.icon'
]);

export interface PlatformLogo {
	body: Uint8Array;
	contentType: string;
}

interface Entry {
	logo: PlatformLogo | null;
	expires: number;
}

const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<PlatformLogo | null>>();

/** The hostname of a platform's URL, which may be stored without a scheme. Null when it does not parse. */
export function platformHostname(platformUrl: string | null | undefined): string | null {
	if (!platformUrl) return null;
	try {
		const url = new URL(platformUrl.startsWith('http') ? platformUrl : `https://${platformUrl}`);
		return url.hostname || null;
	} catch {
		return null;
	}
}

async function fetchLogo(hostname: string, fetchFn: typeof fetch): Promise<PlatformLogo | null> {
	const url = `${FAVICON_SERVICE}?domain=${encodeURIComponent(hostname)}&sz=128`;
	try {
		const res = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
		// Google answers an unknown site with 404 and a generic globe. The page
		// shows its own globe for that, so a 404 is a miss, not an icon.
		if (!res.ok) return null;
		// Raster types only. We serve the bytes from our own origin, and an SVG
		// opened there directly could run script.
		const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
		if (!RASTER_TYPES.has(contentType)) return null;
		const body = new Uint8Array(await res.arrayBuffer());
		if (body.byteLength === 0 || body.byteLength > MAX_BYTES) return null;
		return { body, contentType };
	} catch {
		return null;
	}
}

/**
 * The logo for a hostname, or null when there is none. Concurrent requests for
 * the same site share one fetch.
 */
export async function getPlatformLogo(
	hostname: string,
	fetchFn: typeof fetch = fetch,
	now: number = Date.now()
): Promise<PlatformLogo | null> {
	const key = hostname.toLowerCase();
	const cached = cache.get(key);
	if (cached && cached.expires > now) return cached.logo;

	const pending = inFlight.get(key);
	if (pending) return pending;

	const promise = fetchLogo(key, fetchFn)
		.then((logo) => {
			cache.delete(key);
			cache.set(key, { logo, expires: now + (logo ? HIT_TTL_MS : MISS_TTL_MS) });
			while (cache.size > MAX_ENTRIES) {
				const oldest = cache.keys().next().value;
				if (oldest === undefined) break;
				cache.delete(oldest);
			}
			return logo;
		})
		.finally(() => inFlight.delete(key));
	inFlight.set(key, promise);
	return promise;
}

/** For tests. */
export function clearPlatformLogoCache(): void {
	cache.clear();
	inFlight.clear();
}
