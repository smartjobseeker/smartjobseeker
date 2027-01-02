/** When digestEntry asks the model a second time for the same reading. */
import { beforeEach, expect, it, vi } from 'vitest';
import { LONG_ENTRY_CHARS } from '#lib/application-records.ts';

const mocks = vi.hoisted(() => ({ ask: vi.fn(), find: vi.fn(), set: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: { application_records: { findFirst: mocks.find } },
		update: () => ({ set: mocks.set })
	}
}));
vi.mock('../utils', () => ({ createAndGenerateAiChat: mocks.ask }));

import { digestEntry } from '../entry-digest';

const answer = {
	success: true,
	aiChat: { response: JSON.stringify({ gist: 'A call about the role.', facts: [], ahead: [] }) }
};
const failure = (message: string) => ({ success: false, message, cause: new Error(message) });
const malformed = failure('Failed to parse JSON response from groq: [{"path":["facts",12]}]');

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	mocks.set.mockReturnValue({ where: () => Promise.resolve() });
	mocks.find.mockResolvedValue({
		id: 1,
		application_id: 7,
		record_type: 'transcript',
		title: 'Recruiter call',
		event_date: '2026-10-02',
		content: 'x'.repeat(LONG_ENTRY_CHARS + 1),
		digest: null,
		digest_hash: null,
		file: null,
		application: { id: 7, job: null }
	});
});

it('asks once more after a malformed answer, and keeps the second', async () => {
	mocks.ask.mockResolvedValueOnce(malformed).mockResolvedValueOnce(answer);
	expect((await digestEntry(1, 12))?.gist).toBe('A call about the role.');
	expect(mocks.ask).toHaveBeenCalledTimes(2);
	expect(mocks.ask.mock.calls[1]).toEqual(mocks.ask.mock.calls[0]);
	expect(mocks.set).toHaveBeenCalledOnce();
});

it.each([
	['a second malformed answer', malformed, 2],
	['any other failure', failure('Quota/balance exceeded for groq'), 1]
])('gives up on %s, and stores nothing', async (_what, result, times) => {
	mocks.ask.mockResolvedValue(result);
	expect(await digestEntry(1, 12)).toBeNull();
	expect(mocks.ask).toHaveBeenCalledTimes(times);
	expect(mocks.set).not.toHaveBeenCalled();
});
