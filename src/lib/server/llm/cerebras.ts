/**
 * The Cerebras chat model, with the two settings `@langchain/cerebras` 1.0.4
 * does not pass on.
 *
 * `invocationParams` builds the request from a fixed list of fields:
 *
 * - The token cap goes out as `max_completion_tokens`, which the wrapper reads
 *   from its constructor field `maxCompletionTokens`. Given as `maxTokens`, the
 *   way the other providers take it, it is dropped without a word and the call
 *   has no cap at all.
 * - `reasoning_effort` is not in the list, although the API takes it. gpt-oss
 *   is a reasoning model, and its thoughts are charged against the completion
 *   budget, so the Groq branch caps them at "low": on a small-budget JSON call
 *   they can use up the whole budget and leave an empty answer. Cerebras serves
 *   the same model and is the one other provider on the JSON-mode path, which
 *   makes it the extraction fallback, so it gets the same cap. Probed
 *   2026-12-18 on gpt-oss-120b: "low" is accepted, and a short JSON answer
 *   took 11 reasoning tokens instead of 108.
 */
import { ChatCerebras, type ChatCerebrasInput } from '@langchain/cerebras';

type ReasoningEffort = 'low' | 'medium' | 'high';

class ChatCerebrasWithReasoning extends ChatCerebras {
	private readonly reasoningEffort?: ReasoningEffort;

	constructor(fields: ChatCerebrasInput & { reasoningEffort?: ReasoningEffort }) {
		const { reasoningEffort, ...rest } = fields;
		super(rest);
		this.reasoningEffort = reasoningEffort;
	}

	override invocationParams(options?: this['ParsedCallOptions']) {
		const params = super.invocationParams(options);
		return this.reasoningEffort ? { ...params, reasoning_effort: this.reasoningEffort } : params;
	}
}

export function createCerebrasModel(opts: {
	apiKey: string;
	model: string;
	temperature: number;
	maxTokens: number;
}): ChatCerebras {
	return new ChatCerebrasWithReasoning({
		apiKey: opts.apiKey,
		model: opts.model,
		temperature: opts.temperature,
		maxCompletionTokens: opts.maxTokens,
		...(/gpt-oss/i.test(opts.model) ? { reasoningEffort: 'low' as const } : {})
	});
}
