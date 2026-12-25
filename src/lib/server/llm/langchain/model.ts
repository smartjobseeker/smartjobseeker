/**
 * Builds the LangChain model for a provider, and the messages in LangChain's form.
 */
import { ChatGroq } from '@langchain/groq';
import { createCerebrasModel } from '#lib/server/llm/cerebras.ts';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenAI } from '@langchain/openai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
	AIMessage,
	type BaseMessage,
	HumanMessage,
	SystemMessage,
	ToolMessage
} from '@langchain/core/messages';
import { getEnv } from '#lib/tools/get-env.ts';
import { config } from '#lib/server/config.ts';
import { LLMAuthenticationError } from './errors.js';
import type { ChatMessage } from './types.js';

/**
 * Convert our ChatMessage format to LangChain BaseMessage format
 */
export function convertMessages(messages: ChatMessage[]): BaseMessage[] {
	return messages.map((msg) => {
		switch (msg.role) {
			case 'system':
				return new SystemMessage(msg.content);
			case 'user':
				return new HumanMessage(msg.content);
			case 'assistant':
				return msg.toolCalls?.length
					? new AIMessage({
							content: msg.content,
							tool_calls: msg.toolCalls.map((call) => ({ ...call, type: 'tool_call' as const })),
							...(msg.providerData ? { additional_kwargs: msg.providerData } : {})
						})
					: new AIMessage(msg.content);
			case 'tool':
				return new ToolMessage({
					content: msg.content,
					tool_call_id: msg.toolCallId,
					name: msg.name,
					status: msg.isError ? 'error' : 'success'
				});
			default:
				throw new Error(`Unknown message role: ${(msg as { role: string }).role}`);
		}
	});
}

/**
 * Streaming off, on every model. Nothing here streams tokens, but a call made
 * inside a graph that is being read with `streamEvents` (the assistant agent,
 * ai-chat/agent/graph.ts) inherits that handler, and a LangChain chat model
 * then streams the response and adds the chunks up. google-genai 2.3.2
 * reports input and output tokens as deltas per chunk, so those sum right,
 * and the cached count as the whole on every chunk, so that one does not: the
 * first agent turn with a cache hit recorded 143,829 cached tokens on a
 * 25,784-token call (ai_chats 153573, 2026-10-17). With streaming off,
 * `invoke` is one response with one usage block, whichever caller runs it.
 * Set on the instance: the constructor field of the same name is declared and
 * ignored (core 1.2.12). Token streaming of the reply, when it comes, has to
 * lift this and fix the count instead.
 */
function withoutStreaming<M extends BaseChatModel>(model: M): M {
	model.disableStreaming = true;
	return model;
}

/**
 * Create appropriate LangChain chat model based on provider
 */
export function createLangChainModel(
	provider: string,
	model: string,
	temperature: number,
	maxTokens: number
): BaseChatModel {
	switch (provider) {
		case 'groq': {
			const apiKey = config.groqApiKey || getEnv('SJS_LLM_API_KEY_GROQ', '');
			// GPT-OSS models are reasoning models: they emit reasoning tokens before
			// the answer, all counted against max_completion_tokens. On our
			// small-budget JSON calls (e.g. the 256-token filter-opener lookup) the
			// reasoning can consume the whole budget, leaving an empty body that
			// Groq rejects with `json_validate_failed` (failed_generation: "").
			// Cap reasoning to "low" so a JSON answer always fits; it also cuts
			// latency and cost. Only reasoning models accept this param, so gate it.
			const isReasoningModel = /gpt-oss/i.test(model);
			return withoutStreaming(
				new ChatGroq({
					apiKey,
					model,
					temperature,
					maxTokens,
					...(isReasoningModel ? { reasoningEffort: 'low' } : {})
				})
			);
		}

		case 'gemini': {
			const apiKey = config.geminiApiKey;
			// Gemini thinks before it answers, and the thoughts are billed as output
			// AND charged against maxOutputTokens — the same shape as the gpt-oss
			// reasoning problem handled above, on the provider where nothing bounded
			// it. They appear in `total_tokens` and in neither of the other two
			// counts, so the budget can be exhausted by tokens no log shows: a turn
			// asking for a full job-description rewrite spent 7,219 thinking and had
			// 958 left for the answer against a cap of 8,192 (2.5 Pro). The JSON
			// stopped mid-object, withStructuredOutput parsed it to null, and the
			// user got an error for a turn that had cost real money. Identical
			// prompt, other runs: ~3,800 thinking and a complete answer — which is
			// why it presents as intermittent rather than as the systematic
			// mis-sizing it is.
			//
			// `maxTokens` means "how long an answer may be" — it is what every
			// non-thinking provider above gets, for the answer alone. So the thoughts
			// are given their own room ON TOP of it rather than being made to share
			// it. Sharing is the bug; halving the budget and hoping is the same bug
			// with a smaller constant.
			//
			// Two generations, two dials:
			//
			//  - 2.5 takes a numeric `thinkingBudget`. It is a steer, not a ceiling:
			//    asked for 4,096 the model has still returned 5,571 (measured), which
			//    is why the cap is the sum and not the max of the two. 2.5 Pro cannot
			//    have thinking turned off and rejects a budget below 128.
			//  - 3.x takes a `thinkingLevel` and ignores the sampling parameters.
			//    Probed on gemini-3.8-flash 2026-11-03 (same prompt throughout): a
			//    budget of 2,048 or less turned thinking OFF outright, 4,096 or more
			//    thought like MEDIUM (~500 thoughts on a 300-token answer), LOW did
			//    not think at all, HIGH about half as much again as MEDIUM. So on 3.x
			//    the budget was an on/off switch keyed on `maxTokens`; the level says
			//    what is meant (config.geminiThinkingLevel, MEDIUM by default, which
			//    is what the 8,192-token default was getting). The thoughts' room is
			//    one full answer's worth: the probes thought 1-2x their answer, and
			//    a hard turn thinks more while answering less. `temperature` is left
			//    out: "deprecated and ignored" since 3.6, and the docs say a later
			//    generation returns a 400 for it.
			//
			// Only for models that have it: the field is an error on models that
			// don't think, which is every Gemini before 2.5.
			const generation = /gemini-(\d+)(?:\.(\d+))?/.exec(model);
			const major = generation ? Number(generation[1]) : 0;
			const minor = generation?.[2] ? Number(generation[2]) : 0;
			if (major >= 3) {
				return withoutStreaming(
					new ChatGoogleGenerativeAI({
						apiKey,
						model,
						maxOutputTokens: maxTokens * 2,
						thinkingConfig: { thinkingLevel: config.geminiThinkingLevel }
					})
				);
			}
			const thinks = major === 2 && minor >= 5;
			const thinkingBudget = Math.max(128, Math.floor(maxTokens / 2));
			return withoutStreaming(
				new ChatGoogleGenerativeAI({
					apiKey,
					model,
					temperature,
					maxOutputTokens: thinks ? maxTokens + thinkingBudget : maxTokens,
					...(thinks ? { thinkingConfig: { thinkingBudget } } : {})
				})
			);
		}

		case 'openai': {
			const apiKey = config.openaiApiKey;
			return withoutStreaming(
				new ChatOpenAI({
					apiKey,
					model,
					temperature,
					maxTokens
				})
			);
		}

		case 'deepseek': {
			const apiKey = config.deepseekApiKey;
			return withoutStreaming(
				new ChatOpenAI({
					apiKey,
					model,
					temperature,
					maxTokens,
					configuration: {
						baseURL: 'https://api.deepseek.com'
					}
				})
			);
		}

		case 'cerebras': {
			const apiKey = config.cerebrasApiKey;
			if (!apiKey) {
				throw new LLMAuthenticationError(
					'Cerebras API key not configured. Set SJS_LLM_API_KEY_CEREBRAS.',
					'cerebras',
					model
				);
			}
			// The reasoning cap and the token cap, which the wrapper does not pass
			// on by itself: see llm/cerebras.ts.
			return withoutStreaming(createCerebrasModel({ apiKey, model, temperature, maxTokens }));
		}

		default:
			throw new Error(`Unknown LLM provider: ${provider}`);
	}
}
