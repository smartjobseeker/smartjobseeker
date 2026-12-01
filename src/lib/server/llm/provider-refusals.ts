/**
 * Which providers have refused a call over their bill, and when.
 *
 * The app's own ceiling (spend-limit.ts) knows when it stops itself. It cannot
 * know when a provider stops it: a monthly spend limit set on the provider's
 * account (planning/GO-LIVE.md § 3, the billing alerts), an empty prepaid
 * balance, a billing tier's cap. Those arrive as an error on whatever call
 * happened to be next, and the provider's own email goes to whoever owns the
 * account, possibly hours later. `handleLLMError` (langchain.ts) records each one
 * here when it classifies a quota error, and the worker's watchdog
 * (ops/watchdog.ts) turns a recent one into an operator alert.
 *
 * One Redis hash, a field per provider holding the latest refusal, shared by
 * the app and the worker. It fails open like the spend tally: a Redis that
 * cannot answer records nothing and reports nothing, and never delays or fails
 * the call that is already failing.
 */

import { failOpen } from '../queue/redis-fail-open.js';

const KEY = 'llm:provider-refusals';

/** A refusal older than this is history; the hash itself outlives it. */
const KEY_TTL_SECONDS = 86400;

/** Enough of the provider's text to recognise which limit it was. */
const MAX_MESSAGE_CHARS = 300;

export interface ProviderRefusal {
	provider: string;
	message: string;
	/** Epoch milliseconds. */
	at: number;
}

/** Remember that `provider` refused a call over billing. Never throws. */
export async function recordProviderRefusal(
	provider: string,
	message: string,
	now: number = Date.now()
): Promise<void> {
	const value = JSON.stringify({ message: message.slice(0, MAX_MESSAGE_CHARS), at: now });
	try {
		await failOpen('[LLM refusals] hset', 'not recording this refusal', (client) =>
			client.multi().hset(KEY, provider, value).expire(KEY, KEY_TTL_SECONDS).exec()
		);
	} catch {
		// failOpen already swallows Redis errors; this guards the caller, which
		// does not await.
	}
}

/** The latest refusal per provider, if it came within `withinMs` of `now`. */
export async function recentProviderRefusals(
	withinMs: number,
	now: number = Date.now()
): Promise<ProviderRefusal[]> {
	const raw = await failOpen('[LLM refusals] hgetall', 'reporting none', (client) =>
		client.hgetall(KEY)
	);
	if (!raw) return [];
	const refusals: ProviderRefusal[] = [];
	for (const [provider, json] of Object.entries(raw)) {
		try {
			const { message, at } = JSON.parse(json) as { message?: unknown; at?: unknown };
			if (typeof at !== 'number' || now - at > withinMs) continue;
			refusals.push({ provider, message: typeof message === 'string' ? message : '', at });
		} catch {
			// A field this module did not write: skip it.
		}
	}
	return refusals.sort((a, b) => a.provider.localeCompare(b.provider));
}
