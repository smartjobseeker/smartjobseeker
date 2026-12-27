/**
 * What the skill pass does when its call fails. A provider that is down costs
 * the job its leftover skills. An account whose credits ran out halfway must
 * not: the score would be stored without them, too low, and never made again.
 */
import { expect, it, vi } from 'vitest';
import { CreditHoldError } from '#lib/server/llm/credit-hold.ts';

const ask = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({ createJobMatchingAiChat: ask }));

import { matchLeftoverSkills } from '../matcher.js';

const failed = { success: false, message: 'no', response: null, aiChatId: null };

it('goes on without the skills when the model could not answer', async () => {
	ask.mockResolvedValue(failed);
	expect(await matchLeftoverSkills(1, ['Rust'])).toEqual([]);
});

it('stops the match when no credits came free', async () => {
	ask.mockResolvedValue({ ...failed, cause: new CreditHoldError() });
	await expect(matchLeftoverSkills(1, ['Rust'])).rejects.toBeInstanceOf(CreditHoldError);
});
