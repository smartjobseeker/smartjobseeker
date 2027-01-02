/**
 * Stores a finished call as an ai_chats row.
 */
import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { ai_chats, profiles } from '#lib/server/db/schema.ts';
import type {
	ChatCompletionOptions,
	ChatMessage,
	CompletionResult,
	FallbackTarget,
	TokenUsage
} from '#lib/server/llm/index.ts';
import { promptFingerprint } from '../prompt-fingerprint';
import { tokensToCost } from '#lib/server/billing/credits.ts';
import { estimateProviderCostUsd } from '#lib/server/billing/provider-costs.ts';
import { withCreditHold } from '#lib/server/llm/credit-hold.ts';
import { failedAttemptCounter } from '#lib/server/llm/failed-attempts.ts';
import { recordedTraceId } from '#lib/server/monitoring/telemetry.ts';
import { withoutQuotedAnswer } from '#lib/server/monitoring/quoted-answers.ts';
import type { RetrievalRecord } from '#lib/server/documents/retrieval-record.ts';
import type { CapabilityRecord } from '../capability-record';
import { writingAnonymity } from '#lib/server/profile/anonymity.ts';
import { fetchPromptTemplate, makeFullPrompt } from './prompts.js';
import { reserveAiChatId } from './reserve-ids.js';

/**
 * A generation's prompt, assembled and rendered: everything
 * createAndGenerateAiChat works out before it calls the model, for a caller
 * that makes the calls itself (ai-chat/agent/turn.ts, which makes several per
 * turn and records each with `recordCall`).
 */
export interface AssembledGeneration {
	ok: true;
	promptKey: string;
	template: NonNullable<ReturnType<typeof fetchPromptTemplate>>;
	/** Both prompts with their placeholders filled. */
	systemPrompt: string;
	userPrompt: string;
	/** The raw variables, as the row's `context` column keeps them. */
	context: Record<string, unknown>;
	retrieval: RetrievalRecord | null;
	anonymity: Awaited<ReturnType<typeof writingAnonymity>>;
	isWritingPrompt: boolean;
	/** The provider and model the prompt is routed to (promptRoute). */
	route: { provider: string; model: string };
	fallback: FallbackTarget | undefined;
}

export interface RecordCallOptions {
	profileId: number;
	assembled: AssembledGeneration;
	/**
	 * The row's id, reserved with reserveAiChatId by a caller that opened its
	 * trace from it (aiChatTraceSeed). Reserved here otherwise.
	 */
	aiChatId?: number;
	/**
	 * The first row of a turn that makes several calls (ai-chat/agent): this
	 * row is one of its later rounds, and counts under it.
	 */
	parentId?: number | null;
	followupTo?: number;
	capabilityRecord?: CapabilityRecord | null;
	/** The row's `context` and `retrieval`; the assembly's unless said otherwise. */
	context?: Record<string, unknown> | null;
	retrieval?: RetrievalRecord | null;
	/** Prior messages as the call sends them, for the row's full prompt. */
	historyMessages?: ChatMessage[];
	/**
	 * The call itself, made with whatever the caller binds: a schema, tools. It
	 * passes on the `onFailedAttempt` it is given, or what fails counts for nobody.
	 */
	call: (counting: Pick<ChatCompletionOptions, 'onFailedAttempt'>) => Promise<CompletionResult>;
	/** What of the answer the row keeps; the content as it came unless said otherwise. */
	storeResponse?: (content: string) => string;
	/**
	 * False when the house pays: the row records the tokens and their cost, and
	 * no credits are charged. The jobs this server finds for people are read and
	 * scored this way (sjs-ops planning/CORPUS-MATCHING.md, Billing). For a free
	 * account it comes out of what all of them may use in a day (`countHouseCall`).
	 */
	charge?: boolean;
}

export interface RecordedCall {
	aiChatId: number;
	result: CompletionResult;
	durationMs: number;
}

/**
 * One model call as one `ai_chats` row (planning/LANGFUSE.md § The LLM call;
 * planning/ASSISTANT-AGENT.md § Records and tracing): the row stamped before
 * the call with the template, the context, the retrieval record and the
 * provider asked, and after it with the answer, the usage, the provider that
 * answered, the time and the credits, which are charged to the profile's
 * owner. A call that fails leaves its error and what it cost on the row, and
 * the error is rethrown for the caller to classify.
 *
 * createAndGenerateAiChat makes one of these per generation; the assistant's
 * agent makes one per round of its loop, the later rounds under the first.
 *
 * Runs under a hold on the owner's credits (llm/credit-hold.ts), and throws
 * before anything is recorded when too much of theirs is already running.
 */
export async function recordCall(opts: RecordCallOptions): Promise<RecordedCall> {
	const owner = await ownerOf(opts.profileId);
	return withCreditHold(opts.charge === false ? null : owner, () => recordOwnedCall(opts, owner));
}

async function ownerOf(profileId: number): Promise<string | null> {
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { user_id: true }
	});
	return profile?.user_id ?? null;
}

/** The call, its row, and what it cost: charged to `owner`, or counted as ours. */
async function recordOwnedCall(
	opts: RecordCallOptions,
	owner: string | null
): Promise<RecordedCall> {
	const onTheHouse = opts.charge === false;
	const { profileId, assembled } = opts;
	const { promptKey, template: promptTemplate } = assembled;
	const { provider: activeProvider, model: activeModel } = assembled.route;
	// The row's id comes first, so everything below belongs to a known row
	// (planning/LANGFUSE.md, change 6).
	const reservedAiChatId = opts.aiChatId ?? (await reserveAiChatId());

	// The record with template prompts (not interpolated)
	const [aiChat] = await db
		.insert(ai_chats)
		.values({
			id: reservedAiChatId,
			profile_id: profileId,
			system_prompt: promptTemplate.system_prompt,
			user_prompt: promptTemplate.user_prompt,
			context: JSON.parse(
				JSON.stringify(opts.context === undefined ? assembled.context : opts.context)
			),
			retrieval: opts.retrieval === undefined ? assembled.retrieval : opts.retrieval,
			capabilities: opts.capabilityRecord ?? null,
			followup_to: opts.followupTo,
			parent_id: opts.parentId ?? null,
			prompt_key: promptKey,
			prompt_fingerprint: promptFingerprint(promptTemplate),
			date_created: new Date(),
			provider: activeProvider,
			model: activeModel,
			request_type: 'llm',
			trace_id: recordedTraceId()
		})
		.returning();

	// The full prompt (interpolated combination), as the model sees it
	const historyMessages = opts.historyMessages ?? [];
	const fullPrompt = makeFullPrompt(assembled.systemPrompt, assembled.userPrompt, historyMessages);
	await db.update(ai_chats).set({ full_prompt: fullPrompt }).where(eq(ai_chats.id, aiChat.id));

	const callStarted = performance.now();
	let completionResult: CompletionResult;
	try {
		completionResult = await opts.call({
			onFailedAttempt: failedAttemptCounter(owner, promptKey, { onTheHouse })
		});
	} catch (error) {
		// The provider bills a failed call like a successful one, and the row is
		// the one place left that can say what it used. The account pays nothing
		// for it; it counted against its daily limit for failed calls as it failed.
		const usage = (error as { usage?: TokenUsage } | null)?.usage;
		await db
			.update(ai_chats)
			.set({
				error: error instanceof Error ? error.message : 'Unknown error',
				duration_ms: Math.round(performance.now() - callStarted),
				credits_charged: null,
				...(usage
					? {
							input_tokens: usage.inputTokens,
							output_tokens: usage.outputTokens,
							total_tokens: usage.totalTokens,
							cached_input_tokens: usage.cachedInputTokens,
							reasoning_tokens: usage.reasoningTokens
						}
					: {})
			})
			.where(eq(ai_chats.id, aiChat.id));
		console.error(
			`      📋 Error details: ai_chat ID ${aiChat.id}: ${withoutQuotedAnswer(error instanceof Error ? error.message : String(error))}`
		);
		throw error;
	}
	const durationMs = Math.round(performance.now() - callStarted);

	// The answer and what it cost
	const responseToSave = opts.storeResponse
		? opts.storeResponse(completionResult.content)
		: completionResult.content;
	const usage = completionResult.usage;
	/**
	 * What actually generated this, which is not always what the row was
	 * stamped with at insert time: the stamp is written before the call, and a
	 * writing call that failed over ran somewhere else.
	 *
	 * Re-stamping is not cosmetic. estimateProviderCostUsd prices by
	 * "provider/model" and returns null on a key it doesn't know, so a row left
	 * claiming the primary is a row priced against a model that never ran —
	 * and /admin/costs groups by these two columns, so the error compounds
	 * rather than showing up as one odd number.
	 */
	const ranOn = completionResult.fallbackUsed ?? {
		provider: activeProvider,
		model: activeModel
	};
	const creditsCost = usage && !onTheHouse ? tokensToCost(usage, ranOn.provider, ranOn.model) : 0;

	await db
		.update(ai_chats)
		.set({
			response: responseToSave,
			provider: ranOn.provider,
			model: ranOn.model,
			input_tokens: usage?.inputTokens ?? null,
			output_tokens: usage?.outputTokens ?? null,
			total_tokens: usage?.totalTokens ?? null,
			cached_input_tokens: usage?.cachedInputTokens ?? null,
			reasoning_tokens: usage?.reasoningTokens ?? null,
			duration_ms: durationMs,
			credits_charged: creditsCost || null,
			observation_id: completionResult.observationId ?? null
		})
		.where(eq(ai_chats.id, aiChat.id));

	if (usage && owner && (creditsCost > 0 || onTheHouse)) {
		const { chargeCredits, countHouseCall } = await import('#lib/server/billing/credits.ts');
		const providerCostUsd = estimateProviderCostUsd(
			ranOn.provider,
			ranOn.model,
			usage.inputTokens,
			usage.outputTokens,
			usage.cachedInputTokens,
			usage.reasoningTokens
		);
		if (onTheHouse) {
			await countHouseCall(owner, providerCostUsd);
		} else {
			await chargeCredits(
				owner,
				creditsCost,
				'ai_generation',
				`${promptKey} (${usage.totalTokens} tokens)`,
				{
					aiChatId: aiChat.id,
					promptKey,
					tokens: usage,
					provider: ranOn.provider,
					model: ranOn.model,
					providerCostUsd
				}
			);
		}
	}

	return { aiChatId: aiChat.id, result: completionResult, durationMs };
}
