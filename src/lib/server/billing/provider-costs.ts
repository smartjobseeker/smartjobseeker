/**
 * LLM provider cost lookup for profitability tracking.
 *
 * Maps provider/model combinations to per-token USD costs.
 * Update this file when pricing changes or new models are added.
 *
 * People are charged by this table (`tokensToCost` in cloud's credits.ts), so a
 * price here is what an account's credits go by from the next call on.
 *
 * All costs are in USD per single token (NOT per million).
 * Sources:
 *   - Groq:     https://groq.com/pricing
 *   - DeepSeek: https://api-docs.deepseek.com/quick_start/pricing
 *   - OpenAI:   https://openai.com/api/pricing/
 *   - Gemini:   https://ai.google.dev/gemini-api/docs/pricing
 *   - Cerebras: https://cerebras.ai/pricing
 */

interface TokenRates {
	/** Cost per input token in USD */
	input: number;
	/** Cost per output token in USD */
	output: number;
	/**
	 * Cost per input token served from a cached prefix. Omit where the provider
	 * doesn't discount one — cached tokens then bill at the full `input` rate,
	 * which is the safe direction to be wrong in.
	 */
	cachedInput?: number;
}

/**
 * The single input-token count above which a long-context tier takes over.
 *
 * One constant rather than a per-model number because a caller that aggregates
 * before pricing (the admin cost page groups thousands of calls in SQL) has to
 * split its groups on the same boundary the table prices on, and it can only do
 * that with a value it can put in a WHERE clause. Every `longContext` entry
 * below uses this, and `estimateGroupCostUsd` documents what to do if that ever
 * stops being true.
 */
export const LONG_CONTEXT_THRESHOLD_TOKENS = 200_000;

interface TokenCost extends TokenRates {
	/**
	 * Rates that REPLACE the ones above once a prompt exceeds `thresholdTokens`.
	 *
	 * Gemini 2.5 Pro doubles every rate past 200k input tokens, and a flat table
	 * would under-report exactly the calls worth knowing about. Our worst
	 * measured assistant turn is ~51k, so this does not bind today — it is here
	 * so that the day something does cross the line, the number moves.
	 */
	longContext?: TokenRates & { thresholdTokens: number };
	/**
	 * Rates that REPLACE all of the above from `from` on, for a price change
	 * the provider has announced. A new entry rather than an edit, so a call
	 * keeps the price of the day it was made: /admin/costs prices past months
	 * from this table every time it loads.
	 */
	next?: TokenRates & { from: Date };
}

/**
 * Provider cost table. Keys are "provider/model".
 * Costs are per-token (divide per-million prices by 1_000_000).
 *
 * ⚠️ This file is duplicated: cloud's `src/lib/server/billing/` is bind-mounted
 * over the OSS copy at runtime (docker-compose.yml), so the CLOUD one is what
 * actually prices anything deployed. `oss-stub-drift.test.ts` compares the two
 * directories' exported *symbols*, not their contents — it would not notice a
 * rate that had been fixed on one side only. Change both, keep them identical.
 *
 * Last updated: 2026-12-26
 */
const PROVIDER_COSTS: Record<string, TokenCost> = {
	/**
	 * Groq — https://groq.com/pricing
	 *
	 * `cachedInput` was missing here for as long as the model has been the app
	 * provider, so every token Groq served from a repeated prefix was priced at
	 * the full rate: /admin/costs sums `cached_input_tokens` and handed it to a
	 * pricer that had nowhere to put it. August 2026's invoice cached 155M of
	 * 443M input tokens, so the page was over-stating Groq input by roughly a
	 * sixth — and the profile-first ordering of `score_job_match` and
	 * `extract_matched_skills`, which is what earned that discount, showed up as
	 * no saving at all.
	 *
	 * Half the input rate: Groq documents a flat 50% discount on cached input
	 * tokens, for every model (console.groq.com/docs/prompt-caching, read
	 * 2026-09-08). Nothing model-specific to look up, so a new Groq entry gets
	 * `input / 2` and needs no separate check.
	 */
	'groq/openai/gpt-oss-120b': { input: 0.15e-6, output: 0.6e-6, cachedInput: 0.075e-6 },
	// Same discount, same source.
	'groq/openai/gpt-oss-20b': { input: 0.075e-6, output: 0.3e-6, cachedInput: 0.0375e-6 },
	// llama-4-scout decommissioned 2026-07-17; keep for historical backfill
	'groq/meta-llama/llama-4-scout-17b-16e-instruct': { input: 0.11e-6, output: 0.34e-6 },
	'groq/meta-llama/llama-4-maverick-17b-128e-instruct': { input: 0.5e-6, output: 0.77e-6 },
	'groq/llama-3.3-70b-versatile': { input: 0.59e-6, output: 0.79e-6 },

	/**
	 * TypeSafe — https://docs.typesafe.ai/models. A decision model, not a chat
	 * model: input is billed and output is free. Runs the matcher's skill pass
	 * when SJS_LLM_SKILL_MATCH_PROVIDER is `typesafe` (ai-chat/skill-decisions.ts).
	 */
	'typesafe/jev-1.13.0': { input: 0.042e-6, output: 0 },

	// DeepSeek — https://api-docs.deepseek.com/quick_start/pricing
	// Using cache-miss price for input (worst case). Cache hits are ~10x cheaper.
	'deepseek/deepseek-chat': { input: 0.28e-6, output: 0.42e-6 },

	// OpenAI — https://openai.com/api/pricing/
	'openai/gpt-4o': { input: 2.5e-6, output: 10.0e-6 },
	'openai/gpt-4o-mini': { input: 0.15e-6, output: 0.6e-6 },

	// Gemini — https://ai.google.dev/gemini-api/docs/pricing
	// Note: gemini-2.0-flash-exp is deprecated June 2026
	'gemini/gemini-2.0-flash-exp': { input: 0.1e-6, output: 0.4e-6 },
	'gemini/gemini-2.0-flash': { input: 0.1e-6, output: 0.4e-6 },
	// Was 0.15/0.60 here, which was never this model's price — checked against
	// the pricing page on 2026-08-06 and corrected. Nothing currently runs on it.
	'gemini/gemini-2.5-flash': { input: 0.3e-6, output: 2.5e-6, cachedInput: 0.03e-6 },
	/**
	 * The writing model until 2026-11-03 — every cover letter, application
	 * answer, STAR story, cheat sheet and assistant turn. It was missing from
	 * this table entirely, so `estimateProviderCostUsd` returned null for all
	 * 178 of its charges: the one model where cost actually matters was the one
	 * nobody was measuring.
	 *
	 * Google retires it on 2026-12-01: from then a request naming it is served
	 * by gemini-3.8-flash and billed at that rate. The writing pair moved to
	 * 3.8-flash ahead of that (config.ts); this row stays for the charges it
	 * already priced.
	 */
	'gemini/gemini-2.5-pro': {
		input: 1.25e-6,
		output: 10.0e-6,
		cachedInput: 0.125e-6,
		longContext: {
			thresholdTokens: LONG_CONTEXT_THRESHOLD_TOKENS,
			input: 2.5e-6,
			output: 15.0e-6,
			cachedInput: 0.25e-6
		}
	},
	/**
	 * The 3.x line, priced 2026-09-08 off the pricing page above.
	 *
	 * `gemini-3.8-flash` is the writing and translation model since 2026-11-03
	 * (config.ts) and the tailoring review's since 2026-10-11; the two lite
	 * models are not. `gemini-3.5-flash-lite` was pinned as
	 * one on 2026-09-08 — replayed over nine stored turns it came out ~4x cheaper
	 * than 2.5-pro with no measurable quality regression — and unpinned again on
	 * 2026-09-10, because those nine turns were all PROSE. On the capability
	 * path, where the model has to name a field rather than write a sentence, it
	 * returns a proposal with an empty `changes` array: llm:smoke
	 * "agent-capability (profile section -> namespaced field)" fails 5/5 on
	 * flash-lite and passes 3/3 on 2.5-pro, with the prompts held constant. A
	 * writing model is chosen on both halves or not at all.
	 *
	 * They stay priced anyway. An unpriced model does not fail — it records
	 * providerCostUsd: null and disappears from /admin/costs, which is precisely
	 * how 2.5-pro went unmeasured above — and these three are the ones a retune
	 * would reach for.
	 *
	 * No `cachedInput` on the lite pair: the pricing page lists context caching
	 * as unavailable for 3.5-flash-lite, and cached tokens then bill at the full
	 * input rate, which is the safe direction to be wrong in.
	 *
	 * 3.8-flash's introductory rate doubles on 2027-01-01 (checked against the
	 * pricing page on 2026-12-26). It also thinks more than it writes, billed at
	 * the output rate, so pass `reasoningTokens`.
	 */
	'gemini/gemini-3.8-flash': {
		input: 0.75e-6,
		output: 3.75e-6,
		cachedInput: 0.075e-6,
		next: {
			from: new Date('2027-01-01T00:00:00Z'),
			input: 1.5e-6,
			output: 7.5e-6,
			cachedInput: 0.15e-6
		}
	},
	'gemini/gemini-3.5-flash-lite': { input: 0.3e-6, output: 2.5e-6 },
	'gemini/gemini-3.1-flash-lite': { input: 0.25e-6, output: 1.5e-6 },

	// Cerebras — https://cerebras.ai/pricing; gpt-oss-120b from
	// https://inference-docs.cerebras.ai/models/openai-oss (2026-12-18). No
	// cached-input rate is published, so a cached token prices as input.
	'cerebras/gpt-oss-120b': { input: 0.35e-6, output: 0.75e-6 },
	// llama-3.3-70b deprecated Feb 2026; keeping for backfill of historical data
	'cerebras/llama-3.3-70b': { input: 0.6e-6, output: 0.6e-6 },
	'cerebras/llama-3.1-70b': { input: 0.6e-6, output: 0.6e-6 },
	'cerebras/llama-3.1-8b': { input: 0.1e-6, output: 0.1e-6 }
};

/**
 * Every moment a price in the table changes, oldest first.
 *
 * A caller that sums calls before pricing them has to keep the calls on either
 * side of each of these apart, or one half is billed at the other's rate.
 */
export const RATE_CHANGE_DATES: Date[] = [
	...new Set(Object.values(PROVIDER_COSTS).flatMap((c) => (c.next ? [c.next.from.getTime()] : [])))
]
	.sort((a, b) => a - b)
	.map((t) => new Date(t));

/** The rates in force at `at`, on the long-context tier or the standard one. */
function ratesAt(cost: TokenCost, at: Date, longContext: boolean): TokenRates {
	if (cost.next && at >= cost.next.from) return cost.next;
	return longContext && cost.longContext ? cost.longContext : cost;
}

/**
 * Models we've already complained about, so a missing price is one line in the
 * log rather than one per generation.
 */
const warnedMissingPricing = new Set<string>();

/**
 * Estimate the USD cost of an LLM API call.
 *
 * Returns null if the provider/model combination is not in the pricing table,
 * and now says so out loud. The old doc claimed the null "signals that the
 * table needs updating", but nothing received that signal: null was written
 * into the charge metadata and there it sat. `gemini-2.5-pro` went unpriced
 * across every user-facing generation for as long as it had been the writing
 * model, and the only reason anyone noticed was going looking.
 *
 * `cachedInputTokens` is the subset of `inputTokens` the provider served from a
 * cached prefix — NOT an amount to add on top. LangChain reports it as
 * `usage_metadata.input_token_details.cache_read`, and Gemini 2.5 caches
 * implicitly, so it can be non-zero without anyone asking for it. Passing 0 (or
 * omitting it) prices everything at the full rate, which is the pre-existing
 * behaviour and errs high.
 *
 * `reasoningTokens` is thinking the provider bills at the output rate and did
 * not count in `outputTokens` (TokenUsage.reasoningTokens): an addition, not a
 * subset. Gemini 2.5's thoughts are the case. Omitting it prices only the
 * visible answer, which is how every gemini-2.5-pro call was priced until
 * 2026-09-24, and errs low.
 *
 * `at` is when the call was made, for a model whose price changes on a date.
 */
export function estimateProviderCostUsd(
	provider: string,
	model: string,
	inputTokens: number,
	outputTokens: number,
	cachedInputTokens = 0,
	reasoningTokens = 0,
	at: Date = new Date()
): number | null {
	const key = `${provider}/${model}`;
	const cost = PROVIDER_COSTS[key];
	if (!cost) {
		if (!warnedMissingPricing.has(key)) {
			warnedMissingPricing.add(key);
			console.warn(
				`[billing] No pricing for "${key}" — its generations will record ` +
					`providerCostUsd: null and are invisible to cost tracking. Add it to ` +
					`PROVIDER_COSTS in billing/provider-costs.ts (both copies).`
			);
		}
		return null;
	}

	const rates = ratesAt(
		cost,
		at,
		cost.longContext != null && inputTokens > cost.longContext.thresholdTokens
	);

	// Clamped because it is a subset: a provider reporting more cached tokens
	// than input tokens would otherwise produce a negative fresh-token count and
	// an under-estimate, which is the one direction this must not fail in.
	const cached = Math.min(Math.max(cachedInputTokens, 0), inputTokens);
	const fresh = inputTokens - cached;

	return (
		fresh * rates.input +
		cached * (rates.cachedInput ?? rates.input) +
		(outputTokens + Math.max(reasoningTokens, 0)) * rates.output
	);
}

/**
 * What a call would cost on the dearest model in the table: for charging one whose
 * own price isn't there (`tokensToCost` in credits.ts).
 */
export function dearestModelCostUsd(
	inputTokens: number,
	outputTokens: number,
	at: Date = new Date()
): number {
	return Math.max(
		...Object.values(PROVIDER_COSTS).map((cost) => {
			const rates = ratesAt(cost, at, false);
			return inputTokens * rates.input + outputTokens * rates.output;
		})
	);
}

/**
 * Price a GROUP of calls that share a provider, model and rate tier.
 *
 * Rates are linear within a tier, so summing tokens first and pricing once is
 * exactly equal to pricing each call and adding the results up. That is what
 * lets the admin cost page aggregate in SQL: `ai_chats` is six figures of rows
 * on a busy month and reading them all into memory to call
 * `estimateProviderCostUsd` per row is the shape that made the old page slow
 * enough to be worth avoiding.
 *
 * The equality holds ONLY when every call in the group is on the same tier,
 * which is why `longContext` is an explicit argument rather than something
 * derived from the summed total: a group of ten 30k-token calls sums to 300k
 * and must not be billed at the long-context rate. Group on
 * {@link LONG_CONTEXT_THRESHOLD_TOKENS} and pass the answer in. If a second,
 * different threshold ever enters the table, this argument has to become
 * per-model and the grouping with it.
 *
 * The same goes for time: every call in the group must fall between the same
 * two {@link RATE_CHANGE_DATES}, and `at` is when any one of them was made.
 *
 * Returns null for an unpriced provider/model, same as the per-call function.
 */
export function estimateGroupCostUsd(
	provider: string,
	model: string,
	totals: {
		inputTokens: number;
		outputTokens: number;
		cachedInputTokens?: number;
		reasoningTokens?: number;
	},
	longContext = false,
	at: Date = new Date()
): number | null {
	const key = `${provider}/${model}`;
	const cost = PROVIDER_COSTS[key];
	if (!cost) return null;

	const rates = ratesAt(cost, at, longContext);
	const cached = Math.min(Math.max(totals.cachedInputTokens ?? 0, 0), totals.inputTokens);
	const fresh = totals.inputTokens - cached;

	return (
		fresh * rates.input +
		cached * (rates.cachedInput ?? rates.input) +
		(totals.outputTokens + Math.max(totals.reasoningTokens ?? 0, 0)) * rates.output
	);
}

/**
 * Check if a provider/model combination has known pricing.
 * Useful for logging warnings when pricing is missing.
 */
export function hasProviderPricing(provider: string, model: string): boolean {
	return `${provider}/${model}` in PROVIDER_COSTS;
}
