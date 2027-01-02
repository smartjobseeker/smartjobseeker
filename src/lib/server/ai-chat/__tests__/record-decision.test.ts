/**
 * What a call to Jev leaves behind, and who pays for it. When its answer is
 * incomplete the provider billed it all the same, so the row keeps its tokens and it
 * counts against the owner's daily limit for failed calls; it charges nothing. A call
 * for a job we found for them charges nothing either way, and counts as ours.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { charges, counted, ours, updates, systemOne } = vi.hoisted(() => ({
	charges: [] as { userId: string; credits: number }[],
	counted: [] as { userId: string; credits: number }[],
	ours: [] as { userId: string; costUsd: number | null | undefined }[],
	updates: [] as Record<string, unknown>[],
	systemOne: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: { profiles: { findFirst: async () => ({ user_id: 'u1' }) } },
		execute: async () => ({ rows: [{ id: '7' }] }),
		insert: () => ({ values: async () => undefined }),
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
	loadProfileData: vi.fn().mockResolvedValue({ schema: {}, data: { title: 'Engineer' } })
}));
vi.mock('#lib/server/llm/typesafe.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/llm/typesafe.ts')>()),
	systemOne
}));
vi.mock('#lib/server/billing/credits.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/billing/credits.ts')>()),
	tokensToCost: (usage: { totalTokens: number }) => usage.totalTokens / 1000,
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

import { decideMatchedSkills } from '../job-utils';

const usage = { input_tokens: 9000, output_tokens: 1000 };
const tokens = { input_tokens: 9000, output_tokens: 1000, total_tokens: 10_000 };
/** What Jev bills for it: the input alone. */
const COST_USD = 9000 * 0.042e-6;

describe('a decision by Jev', () => {
	beforeEach(() => {
		charges.length = 0;
		counted.length = 0;
		ours.length = 0;
		updates.length = 0;
		systemOne.mockReset();
	});

	it('charges a complete answer and counts no failure', async () => {
		systemOne.mockResolvedValue({
			model: 'jev',
			answers: { s0: { type: 'noul', noul: 1 } },
			usage
		});
		expect(await decideMatchedSkills(1, ['Rust'])).toEqual(['Rust']);
		expect(charges).toEqual([{ userId: 'u1', credits: 10 }]);
		expect(counted).toEqual([]);
		expect(ours).toEqual([]);
		expect(updates).toEqual([expect.objectContaining({ ...tokens, credits_charged: 10 })]);
	});

	it('charges nothing when the house pays, and counts what it cost us', async () => {
		systemOne.mockResolvedValue({
			model: 'jev',
			answers: { s0: { type: 'noul', noul: 1 } },
			usage
		});
		expect(await decideMatchedSkills(1, ['Rust'], { charge: false })).toEqual(['Rust']);
		expect(charges).toEqual([]);
		expect(ours).toEqual([{ userId: 'u1', costUsd: expect.closeTo(COST_USD, 9) }]);
		expect(updates).toEqual([expect.objectContaining({ ...tokens, credits_charged: null })]);
	});

	it('counts an incomplete answer as a failed call, with its tokens on the row', async () => {
		systemOne.mockResolvedValue({ model: 'jev', answers: {}, usage });
		await expect(decideMatchedSkills(1, ['Rust'])).rejects.toThrow('Jev returned no answer');
		expect(charges).toEqual([]);
		expect(counted).toEqual([{ userId: 'u1', credits: 10 }]);
		expect(updates).toEqual([
			expect.objectContaining({ ...tokens, error: expect.stringContaining('no answer') })
		]);
	});

	it('counts an incomplete answer as ours when the house pays, not against the owner', async () => {
		systemOne.mockResolvedValue({ model: 'jev', answers: {}, usage });
		await expect(decideMatchedSkills(1, ['Rust'], { charge: false })).rejects.toThrow();
		expect(counted).toEqual([]);
		expect(ours).toEqual([{ userId: 'u1', costUsd: expect.closeTo(COST_USD, 9) }]);
		expect(updates[0]).toMatchObject(tokens);
	});

	it('counts nothing when Jev never answered', async () => {
		systemOne.mockRejectedValue(new Error('TypeSafe HTTP 503'));
		await expect(decideMatchedSkills(1, ['Rust'])).rejects.toThrow('503');
		expect(counted).toEqual([]);
		expect(updates[0]).not.toHaveProperty('total_tokens');
	});
});
