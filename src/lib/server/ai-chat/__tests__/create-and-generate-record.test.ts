/**
 * What createAndGenerateAiChat writes to `ai_chats` about the call itself:
 * which prompt it ran and which version of it, what the model spent, and how
 * long it took.
 *
 * Everything around the call is stubbed. The profile has no account, so no
 * spend or credit check runs, and the model is a mock that returns a fixed
 * answer and usage.
 */
import { CreditHoldError } from '#lib/server/llm/credit-hold.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { charges, counted, ours, inserts, updates, mockGenerate, holds, owner } = vi.hoisted(() => ({
	charges: [] as { userId: string; credits: number }[],
	counted: [] as { userId: string; credits: number }[],
	ours: [] as { userId: string; costUsd: number | null | undefined }[],
	holds: [] as (string | null)[],
	owner: { user_id: null as string | null },
	inserts: [] as Record<string, unknown>[],
	updates: [] as Record<string, unknown>[],
	mockGenerate: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			profiles: { findFirst: async () => owner },
			ai_chats: {
				findFirst: vi.fn().mockResolvedValue({
					id: 7,
					profile_id: 1,
					system_prompt: '',
					user_prompt: '',
					full_prompt: '',
					response: 'short',
					date_created: null,
					date_updated: null
				})
			}
		},
		// reserveAiChatId's nextval, before any other work.
		execute: async () => ({ rows: [{ id: '7' }] }),
		insert: () => ({
			values: (values: Record<string, unknown>) => {
				inserts.push(values);
				return { returning: async () => [{ id: 7, ...values }] };
			}
		}),
		update: () => ({
			set: (values: Record<string, unknown>) => {
				updates.push(values);
				return { where: async () => undefined };
			}
		})
	}
}));

vi.mock('../profile-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('../profile-data')>()),
	loadProfileData: vi.fn().mockResolvedValue({ schema: {}, data: {} })
}));

vi.mock('#lib/server/llm/index.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/llm/index.ts')>()),
	generateChatCompletionTracked: mockGenerate
}));

vi.mock('#lib/server/llm/credit-hold.ts', async (original) => ({
	...(await original<typeof import('#lib/server/llm/credit-hold.ts')>()),
	withCreditHold: (userId: string | null, call: () => unknown) => {
		holds.push(userId);
		return call();
	}
}));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => ({ allowed: true })
}));
vi.mock('#lib/server/billing/credits.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/billing/credits.ts')>()),
	getBalance: async () => ({ available: 100 }),
	chargeCredits: async (userId: string, credits: number) => {
		charges.push({ userId, credits });
	},
	countFailedCredits: async (userId: string, credits: number) => {
		counted.push({ userId, credits });
		return false;
	},
	countHouseCall: async (userId: string, costUsd: number | null | undefined) => {
		ours.push({ userId, costUsd });
	}
}));

import { wasBilled } from '#lib/server/worker/unscorable-jobs.ts';
import { runProfileAiChat } from '../job-utils';
import { createAndGenerateAiChat } from '../utils';
import { loadProfileData } from '../profile-data';
import { LOOKING_FOR_NOTE } from '../profile-fields';
import { promptTemplates } from '../prompt-templates';
import { promptFingerprint } from '../prompt-fingerprint';
import { promptVariables } from '../render-prompt';

describe('createAndGenerateAiChat: the record of the call', () => {
	beforeEach(() => {
		inserts.length = 0;
		updates.length = 0;
		holds.length = 0;
		charges.length = 0;
		counted.length = 0;
		ours.length = 0;
		owner.user_id = null;
		mockGenerate.mockReset().mockResolvedValue({
			content: 'short',
			usage: {
				inputTokens: 100,
				outputTokens: 20,
				totalTokens: 820,
				cachedInputTokens: 0,
				reasoningTokens: 700
			}
		});
	});

	const run = () =>
		createAndGenerateAiChat(1, 'compact_job_description', { jobDescription: 'A long posting' });
	/** The same for a job this server found for them, which we pay for. */
	const runOnTheHouse = () =>
		createAndGenerateAiChat(
			1,
			'compact_job_description',
			{ jobDescription: 'A long posting' },
			undefined,
			{ charge: false }
		);

	it("runs under a hold on the owner's credits, and under none when the house pays", async () => {
		owner.user_id = 'u1';
		await run();
		await runOnTheHouse();
		expect(holds).toEqual(['u1', null]);
	});

	it('is charged to the owner, or counted as ours with what it cost', async () => {
		owner.user_id = 'u1';
		await run();
		expect([charges.length, ours]).toEqual([1, []]);

		charges.length = 0;
		await runOnTheHouse();
		expect(charges).toEqual([]);
		expect(ours).toEqual([{ userId: 'u1', costUsd: expect.any(Number) }]);
		expect(ours[0].costUsd).toBeGreaterThan(0);
		expect(updates.filter((row) => 'response' in row).at(-1)?.credits_charged).toBeNull();
	});

	describe('the attempts a provider billed and that answered nothing (SEC-010)', () => {
		const failedAttempt = {
			provider: 'groq',
			model: 'openai/gpt-oss-120b',
			usage: {
				inputTokens: 9000,
				outputTokens: 3000,
				totalTokens: 12000,
				cachedInputTokens: 0,
				reasoningTokens: 0
			}
		};
		type Options = { onFailedAttempt?: (attempt: unknown) => Promise<boolean> };
		/** A model call whose first attempt fails, and that then ends in `outcome`. */
		const failsOnce = (outcome: () => unknown) => async (_messages: unknown, options: Options) => {
			await options.onFailedAttempt?.(failedAttempt);
			return outcome();
		};
		const cutOff = () => {
			throw new Error('cut off');
		};

		it('count against the owner’s daily limit and charge nothing when the call fails', async () => {
			owner.user_id = 'u1';
			mockGenerate.mockImplementation(failsOnce(cutOff));
			await run().catch(() => undefined);
			expect(counted).toEqual([{ userId: 'u1', credits: expect.any(Number) }]);
			expect(charges).toEqual([]);
			expect(updates.find((row) => row.error)).toMatchObject({ credits_charged: null });
		});

		// The matcher stops asking about a posting by this (worker/unscorable-jobs.ts).
		it.each([
			'Failed to generate JSON matching score_job_match: no answer',
			'Model output was cut off'
		])('are still on what the matcher gets back, after "%s"', async (message) => {
			mockGenerate.mockRejectedValue(
				Object.assign(new Error(message), { failedAttempts: [failedAttempt] })
			);
			const result = await runProfileAiChat(1, 'compact_job_description', {
				jobDescription: 'A long posting'
			});
			expect(result.success).toBe(false);
			expect(wasBilled(new Error('not scored', { cause: result.cause }))).toBe(true);
		});

		it('count beside the answer that came after them, which alone is charged', async () => {
			owner.user_id = 'u1';
			const answer = await mockGenerate();
			mockGenerate.mockImplementation(failsOnce(() => answer));
			await run();
			expect(counted).toHaveLength(1);
			expect(charges).toHaveLength(1);
			expect(updates.find((row) => row.credits_charged)?.credits_charged).toBe(charges[0].credits);
		});

		it('cost the owner nothing when none was billed, or when the house pays', async () => {
			owner.user_id = 'u1';
			mockGenerate.mockRejectedValueOnce(new Error('503 Service Unavailable'));
			await run().catch(() => undefined);
			expect(ours).toEqual([]);
			mockGenerate.mockImplementationOnce(failsOnce(cutOff));
			await runOnTheHouse().catch(() => undefined);
			expect(charges).toEqual([]);
			expect(counted).toEqual([]);
			expect(ours).toEqual([{ userId: 'u1', costUsd: expect.any(Number) }]);
		});
	});

	it('stores the prompt key and the fingerprint of the template that ran', async () => {
		const result = await run();

		expect(result.success).toBe(true);
		expect(inserts).toHaveLength(1);
		expect(inserts[0]).toMatchObject({
			prompt_key: 'compact_job_description',
			prompt_fingerprint: promptFingerprint(promptTemplates.compact_job_description)
		});
		expect(inserts[0].prompt_fingerprint).toMatch(/^[0-9a-f]{16}$/);
	});

	it('inserts the row under the id reserved before the work began', async () => {
		await run();
		expect(inserts[0].id).toBe(7);

		inserts.length = 0;
		await createAndGenerateAiChat(
			1,
			'compact_job_description',
			{ jobDescription: 'A long posting' },
			undefined,
			{ aiChatId: 4242 }
		);
		// A caller that reserved it to seed its trace gets its row under that id.
		expect(inserts[0].id).toBe(4242);
	});

	it('tells the model call which prompt it is making', async () => {
		await run();

		expect(mockGenerate).toHaveBeenCalledTimes(1);
		expect(mockGenerate.mock.calls[0][1]).toMatchObject({ promptKey: 'compact_job_description' });
	});

	it('says how to use what they are looking for, only when the profile has it', async () => {
		const template = promptTemplates.answer_application_question;
		const values = Object.fromEntries(
			[...promptVariables(template.system_prompt), ...promptVariables(template.user_prompt)]
				.filter((name) => name !== 'data')
				.map((name) => [name, ''])
		);
		const systemPrompt = async (data: Record<string, unknown>) => {
			vi.mocked(loadProfileData).mockResolvedValueOnce({ schema: {}, data });
			await createAndGenerateAiChat(1, 'answer_application_question', values);
			return JSON.stringify(mockGenerate.mock.calls.at(-1)?.[0]);
		};
		const note = JSON.stringify(LOOKING_FOR_NOTE).slice(1, -1);

		expect(await systemPrompt({ looking_for_text: 'A small product team.' })).toContain(note);
		expect(await systemPrompt({ looking_for_text: null })).not.toContain(note);
		expect(await systemPrompt({ title: 'Engineer' })).not.toContain(note);
	});

	// A writing prompt runs because someone asked for a text, and asking again
	// wants a different one, not a copy. See ChatCompletionOptions.cache.
	it('keeps a writing prompt out of the response cache', async () => {
		const template = promptTemplates.answer_application_question;
		const blanks = Object.fromEntries(
			[...promptVariables(template.system_prompt), ...promptVariables(template.user_prompt)].map(
				(name) => [name, '']
			)
		);

		const result = await createAndGenerateAiChat(1, 'answer_application_question', blanks);

		expect(result.success).toBe(true);
		expect(mockGenerate.mock.calls[0][1]).toMatchObject({ cache: false });
	});

	it('lets every other prompt use it', async () => {
		await run();

		expect(mockGenerate.mock.calls[0][1]).toMatchObject({ cache: true });
	});

	it('records the thinking tokens, and counts them in the total it charges on', async () => {
		await run();

		const saved = updates.find((u) => 'response' in u);
		expect(saved).toMatchObject({
			output_tokens: 20,
			reasoning_tokens: 700,
			total_tokens: 820
		});
	});

	it('records how long the model call took', async () => {
		await run();

		const saved = updates.find((u) => 'response' in u);
		expect(saved?.duration_ms).toEqual(expect.any(Number));
		expect(saved?.duration_ms).toBeGreaterThanOrEqual(0);
	});

	it('records the duration and the spend of a failed call too', async () => {
		mockGenerate.mockReset().mockRejectedValue(
			Object.assign(new Error('no usable structured output'), {
				usage: {
					inputTokens: 100,
					outputTokens: 0,
					totalTokens: 8100,
					cachedInputTokens: 0,
					reasoningTokens: 8000
				}
			})
		);

		const result = await run();

		expect(result.success).toBe(false);
		const failed = updates.find((u) => 'error' in u);
		expect(failed).toMatchObject({ reasoning_tokens: 8000, duration_ms: expect.any(Number) });
	});

	it('says it as it is when no credits came free, and hands on the error', async () => {
		mockGenerate.mockReset().mockRejectedValue(new CreditHoldError());
		const result = await run();
		expect(result).toMatchObject({
			success: false,
			message: expect.stringMatching(/^Too much is running at once/),
			cause: expect.any(CreditHoldError)
		});
	});
});
