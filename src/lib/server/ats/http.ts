import { AtsHttpError, type AtsProvider } from './types.js';

/** A hung upstream must not hold a sweep slot; the biggest board seen (Stripe, 6 MB) answers in seconds. */
export const REQUEST_TIMEOUT_MS = 30_000;

const USER_AGENT = 'SmartJobSeeker/ats-feeds (+https://smartjobseeker.com)';

export type JsonResult<T> = { status: 'ok'; body: T } | { status: 'gone' };

/**
 * GET a board endpoint. 404 is `gone`; 502–504 are retried a few times with
 * backoff; anything else non-OK throws `AtsHttpError` with the latency and the
 * Retry-After header, so the sweep can tell a throttled board from a closed
 * one. 429 is not retried here on purpose: the sweep owns the per-provider
 * budget and would rather move on than sleep in a slot.
 */
async function fetchBoard(
	provider: AtsProvider,
	slug: string,
	url: string,
	accept: string,
	tries: number
): Promise<Response | 'gone'> {
	for (let attempt = 0; ; attempt++) {
		const started = Date.now();
		const res = await fetch(url, {
			headers: { accept, 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
		});
		const elapsedMs = Date.now() - started;
		if (res.ok) return res;
		if (res.status === 404) {
			await res.body?.cancel();
			return 'gone';
		}
		const transient = res.status >= 502 && res.status <= 504;
		if (transient && attempt < tries - 1) {
			await res.body?.cancel();
			await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
			continue;
		}
		const retryAfter = Number(res.headers.get('retry-after'));
		await res.body?.cancel();
		throw new AtsHttpError(
			provider,
			slug,
			res.status,
			elapsedMs,
			Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null
		);
	}
}

/** A board endpoint as JSON; see `fetchBoard` for the statuses. */
export async function fetchBoardJson<T>(
	provider: AtsProvider,
	slug: string,
	url: string,
	tries = 3
): Promise<JsonResult<T>> {
	const res = await fetchBoard(provider, slug, url, 'application/json', tries);
	return res === 'gone' ? { status: 'gone' } : { status: 'ok', body: (await res.json()) as T };
}

/** A board endpoint as text, for an RSS feed; see `fetchBoard` for the statuses. */
export async function fetchBoardText(
	provider: AtsProvider,
	slug: string,
	url: string,
	tries = 3
): Promise<JsonResult<string>> {
	const res = await fetchBoard(provider, slug, url, 'application/rss+xml, application/xml', tries);
	return res === 'gone' ? { status: 'gone' } : { status: 'ok', body: await res.text() };
}
