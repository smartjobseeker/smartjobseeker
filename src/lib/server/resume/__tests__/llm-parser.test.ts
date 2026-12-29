import { beforeEach, describe, expect, it, vi } from 'vitest';

const answer = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/llm/index.ts', () => ({ generateChatCompletionTracked: answer }));
vi.mock('#lib/server/llm/credit-hold.ts', () => ({
	withCreditHold: (_user: string | null, work: () => unknown) => work()
}));
vi.mock('#lib/server/llm/failed-attempts.ts', () => ({ failedAttemptCounter: () => undefined }));

import { parseResumeWithLLM } from '../llm-parser.ts';

const read = (basics: Record<string, unknown>) =>
	answer.mockResolvedValue({ content: JSON.stringify({ basics: { name: 'Alex', ...basics } }) });

beforeEach(() => answer.mockReset());

describe('parseResumeWithLLM', () => {
	it('puts a Stack Overflow link under the other profiles', async () => {
		read({ stackoverflow: 'stackoverflow.com/users/123/alex' });
		const { basics } = await parseResumeWithLLM('Alex');
		expect(basics.otherProfiles).toMatchObject([
			{ name: 'Stack Overflow', url: 'https://stackoverflow.com/users/123/alex' }
		]);
		expect(basics).not.toHaveProperty('stackoverflow');
	});

	it('has no other profiles for a resume without one', async () => {
		read({ stackoverflow: null });
		expect((await parseResumeWithLLM('Alex')).basics).toEqual({ name: 'Alex' });
	});

	it('still asks the model for it', async () => {
		read({});
		await parseResumeWithLLM('Alex');
		const { schema } = answer.mock.calls[0][1].structuredOutput;
		expect(schema.shape.basics.shape).toHaveProperty('stackoverflow');
	});
});
