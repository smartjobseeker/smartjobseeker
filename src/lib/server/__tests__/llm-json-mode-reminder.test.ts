/**
 * What the model wrapper adds to a prompt that goes out in JSON mode.
 *
 * It once named a key, "letter", for every schema whose name held `write_`.
 * That was right while only letters did. By the time an achievement was written
 * the same way, the reminder and the prompt named different keys, and about one
 * reply in fifteen followed the reminder: the line came back under "letter",
 * and the user was told that the model had returned nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import type { z } from 'zod';

vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: vi.fn(() => 'test-api-key')
}));

vi.mock('../config', () => ({
	config: {
		groqApiKey: 'test-groq-key',
		retryMaxAttempts: 1,
		retryInitialDelay: 1,
		retryMaxDelay: 2,
		llmCacheTTL: 3600000,
		llmProvider: 'groq',
		llmModel: 'openai/gpt-oss-120b'
	}
}));

const { mockGroqInvoke } = vi.hoisted(() => ({ mockGroqInvoke: vi.fn() }));

vi.mock('@langchain/groq', () => ({
	ChatGroq: class ChatGroq {
		constructor() {}
		async invoke(messages: unknown) {
			return mockGroqInvoke(messages);
		}
	}
}));

import { generateChatCompletion } from '../llm';
import { llmCache } from '../llm/cache';
import {
	followupLetterSchema,
	writeAchievementFromAnswerSchema,
	writeLetterSchema
} from '../schemas/ai-prompt-schemas';

const PROMPT = 'Return the JSON object described above.';

/** What the wrapper put after the prompt. */
async function reminderFor(
	name: string,
	schema: z.ZodType,
	reply: Record<string, unknown>
): Promise<string> {
	mockGroqInvoke.mockResolvedValueOnce(new AIMessage({ content: JSON.stringify(reply) }));
	await generateChatCompletion([{ role: 'user', content: PROMPT }], {
		structuredOutput: { name, schema }
	});
	const messages = mockGroqInvoke.mock.calls.at(-1)![0] as BaseMessage[];
	const sent = String(messages.at(-1)!.content);
	expect(sent.startsWith(PROMPT)).toBe(true);
	return sent.slice(PROMPT.length);
}

describe('the JSON mode reminder', () => {
	beforeEach(async () => {
		mockGroqInvoke.mockReset();
		await llmCache.clear();
	});

	it('is the same for every schema, so it cannot contradict the prompt', async () => {
		const achievement = await reminderFor(
			'write_achievement_from_answer',
			writeAchievementFromAnswerSchema,
			{ achievement: 'The retry queue ended the manual reruns.', usedFromAnswer: '' }
		);
		const letter = await reminderFor('write_cover_letter', writeLetterSchema, { text: 'Hello,' });
		const followup = await reminderFor('followup_letter', followupLetterSchema, { text: 'Hello,' });

		expect(achievement).toContain('Output ONLY a valid JSON object');
		expect(achievement).not.toContain('"letter"');
		expect(letter).toBe(achievement);
		expect(followup).toBe(achievement);
	});
});
